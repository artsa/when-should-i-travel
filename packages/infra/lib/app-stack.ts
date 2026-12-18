import fs from 'node:fs';
import path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpUserPoolAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as cr from 'aws-cdk-lib/custom-resources';
import type { Construct } from 'constructs';

export interface AppStackProps extends cdk.StackProps {
  domainName: string;
  certificate?: acm.ICertificate;
  certificateArn?: string;
  enableGoogleIdp?: boolean;
  mapboxPublicToken?: string;
  backendDistPath?: string;
  frontendDistPath?: string;
}

export class AppStack extends cdk.Stack {
  readonly table: dynamodb.Table;
  readonly userPool: cognito.UserPool;
  readonly httpApi: apigwv2.HttpApi;
  readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);

    const backendDistDir =
      props.backendDistPath ?? path.resolve(import.meta.dirname, '../../backend/dist/handlers');
    const hasBuiltHandlers = fs.existsSync(backendDistDir);

    const frontendDistDir =
      props.frontendDistPath ?? path.resolve(import.meta.dirname, '../../frontend/dist');
    const hasBuiltFrontend = fs.existsSync(frontendDistDir);

    const createHandlerCode = (handlerFile: string): lambda.Code => {
      if (hasBuiltHandlers) {
        return lambda.Code.fromAsset(backendDistDir);
      }
      // Allows clean `cdk synth` and infra unit testing before backend build artifacts exist
      return lambda.Code.fromInline(
        `export const handler = async () => ({ statusCode: 503, body: JSON.stringify({ error: 'Build backend first: ${handlerFile}' }) });`,
      );
    };

    // 1. Single-table DynamoDB (On-Demand, TTL enabled, encrypted)
    this.table = new dynamodb.Table(this, 'AppTable', {
      tableName: 'WhenShouldITravelTable',
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // 2. Cognito Pre Sign-Up Trigger (Node.js 26) enforcing invite allowlist + disabled user check
    const preSignUpLogGroup = new logs.LogGroup(this, 'PreSignUpLogGroup', {
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const preSignUpFn = new lambda.Function(this, 'PreSignUpFunction', {
      runtime: lambda.Runtime.NODEJS_26_X,
      architecture: lambda.Architecture.ARM_64,
      handler: hasBuiltHandlers ? 'preSignUp.handler' : 'index.handler',
      code: createHandlerCode('preSignUp.mjs'),
      memorySize: 256,
      timeout: cdk.Duration.seconds(5),
      logGroup: preSignUpLogGroup,
      environment: {
        TABLE_NAME: this.table.tableName,
      },
    });
    this.table.grantReadWriteData(preSignUpFn);

    // 3. Invite-only Amazon Cognito User Pool (10,000 free MAUs/mo for direct + Google social IdP)
    // selfSignUpEnabled is true so invited users can set their own password on first visit;
    // the PreSignUp Lambda rejects any email not present (or marked DISABLED) in DynamoDB.
    this.userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'when-should-i-travel-users',
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      lambdaTriggers: {
        preSignUp: preSignUpFn,
      },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Allow Pre Sign-Up trigger to link Google social logins to existing invited Cognito users
    preSignUpFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['cognito-idp:ListUsers', 'cognito-idp:AdminLinkProviderForUser'],
        resources: [
          cdk.Arn.format({ service: 'cognito-idp', resource: 'userpool', resourceName: '*' }, this),
        ],
      }),
    );

    const userPoolDomain = this.userPool.addDomain('CognitoDomain', {
      cognitoDomain: {
        domainPrefix: `when-should-i-travel-${this.account.slice(-6)}`,
      },
    });
    const cognitoDomainHost = `${userPoolDomain.domainName}.auth.${this.region}.amazoncognito.com`;

    const supportedProviders: cognito.UserPoolClientIdentityProvider[] = [
      cognito.UserPoolClientIdentityProvider.COGNITO,
    ];

    let googleProvider: cognito.UserPoolIdentityProviderGoogle | undefined;
    if (props.enableGoogleIdp) {
      const googleClientId = ssm.StringParameter.valueForStringParameter(
        this,
        '/when-should-i-travel/google-oauth-client-id',
      );

      // CloudFormation does not support `{{resolve:ssm-secure:...}}` inside
      // AWS::Cognito::UserPoolIdentityProvider (fails with E1027). Reading the
      // $0 SSM SecureString via a scoped deploy-time AwsCustomResource keeps the
      // secret out of templates/git while avoiding AWS Secrets Manager fees.
      const googleSecretArn = cdk.Arn.format(
        {
          service: 'ssm',
          resource: 'parameter',
          resourceName: 'when-should-i-travel/google-oauth-client-secret',
        },
        this,
      );
      const googleSecretLookup = new cr.AwsCustomResource(this, 'GoogleSecretLookup', {
        installLatestAwsSdk: false,
        onUpdate: {
          service: 'SSM',
          action: 'getParameter',
          parameters: {
            Name: '/when-should-i-travel/google-oauth-client-secret',
            WithDecryption: true,
          },
          physicalResourceId: cr.PhysicalResourceId.of('GoogleOAuthClientSecretLookup'),
        },
        policy: cr.AwsCustomResourcePolicy.fromStatements([
          new iam.PolicyStatement({
            actions: ['ssm:GetParameter'],
            resources: [googleSecretArn],
          }),
        ]),
      });

      const googleClientSecret = cdk.SecretValue.unsafePlainText(
        googleSecretLookup.getResponseField('Parameter.Value'),
      );

      googleProvider = new cognito.UserPoolIdentityProviderGoogle(this, 'GoogleIdp', {
        userPool: this.userPool,
        clientId: googleClientId,
        clientSecretValue: googleClientSecret,
        scopes: ['openid', 'email', 'profile'],
        attributeMapping: {
          email: cognito.ProviderAttribute.GOOGLE_EMAIL,
          givenName: cognito.ProviderAttribute.GOOGLE_GIVEN_NAME,
          familyName: cognito.ProviderAttribute.GOOGLE_FAMILY_NAME,
        },
      });
      supportedProviders.push(cognito.UserPoolClientIdentityProvider.GOOGLE);
    }

    const userPoolClient = this.userPool.addClient('WebClient', {
      authFlows: { userSrp: true },
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: [
          `https://${props.domainName}/auth/callback`,
          'http://localhost:5173/auth/callback',
        ],
        logoutUrls: [`https://${props.domainName}/`, 'http://localhost:5173/'],
      },
      supportedIdentityProviders: supportedProviders,
      preventUserExistenceErrors: true,
    });

    if (googleProvider) {
      userPoolClient.node.addDependency(googleProvider);
    }

    // Calcite-themed Cognito Hosted UI (strictly using AWS Cognito's allowlisted CSS classes/properties)
    const calciteHostedUiCss = [
      '.banner-customizable { padding: 20px 0px 20px 0px; background-color: #3C4044; }',
      '.background-customizable { background-color: #F4F3F2; }',
      '.label-customizable { color: #3C4044; font-weight: 600; }',
      '.textDescription-customizable { padding-top: 8px; padding-bottom: 8px; display: block; font-size: 14px; color: #3C4044; }',
      '.idpDescription-customizable { padding-top: 8px; padding-bottom: 8px; display: block; font-size: 14px; color: #3C4044; }',
      '.inputField-customizable { width: 100%; height: 40px; color: #1E2023; background-color: #FFFFFF; border: 1px solid #C8C6C4; }',
      '.inputField-customizable:focus { border-color: #FD7B41; }',
      '.submitButton-customizable { font-size: 15px; font-weight: bold; margin: 16px 0px 10px 0px; width: 100%; height: 42px; color: #1E2023; background-color: #FD7B41; }',
      '.submitButton-customizable:hover { color: #1E2023; background-color: #E6642B; }',
      '.idpButton-customizable { height: 42px; width: 100%; text-align: center; margin-bottom: 12px; color: #1E2023; background-color: #EDBF9B; border-color: #D8A47B; }',
      '.idpButton-customizable:hover { color: #1E2023; background-color: #E3AC80; }',
      '.socialButton-customizable { height: 42px; text-align: center; width: 100%; margin-bottom: 12px; }',
      '.errorMessage-customizable { margin: 10px 0px 10px 0px; padding: 10px; font-size: 13px; width: 100%; background: #FFF5F5; border: 1px solid #E03131; color: #C92A2A; box-sizing: border-box; }',
      '.legalText-customizable { color: #5C6268; font-size: 12px; }',
      '.passwordCheck-valid-customizable { color: #2E7D32; }',
      '.passwordCheck-notValid-customizable { color: #C92A2A; }',
    ].join('\n');

    const hostedUiBranding = new cognito.CfnUserPoolUICustomizationAttachment(
      this,
      'CalciteHostedUiBranding',
      {
        userPoolId: this.userPool.userPoolId,
        clientId: userPoolClient.userPoolClientId,
        css: calciteHostedUiCss,
      },
    );
    hostedUiBranding.node.addDependency(userPoolDomain);

    // 4. Backend Lambdas (Node.js 26, ARM64, 7-day logs, tight timeouts)
    const commonEnv = {
      TABLE_NAME: this.table.tableName,
      ROUTING_PROVIDER: 'mapbox',
      MAPBOX_TOKEN_SSM_PARAM: '/when-should-i-travel/mapbox-secret-token',
      DIGITRAFFIC_USER: 'when-should-i-travel/1.0 (ajama.io)',
      DAILY_PLAN_QUOTA: '60',
      DAILY_GEOCODE_QUOTA: '200',
    };

    const makeApiLambda = (
      fnId: string,
      handlerName: string,
      memorySize: number,
      timeoutSeconds: number,
      needsMapboxSecret: boolean,
    ): lambda.Function => {
      const logGroup = new logs.LogGroup(this, `${fnId}Logs`, {
        retention: logs.RetentionDays.ONE_WEEK,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      });
      const fn = new lambda.Function(this, fnId, {
        runtime: lambda.Runtime.NODEJS_26_X,
        architecture: lambda.Architecture.ARM_64,
        handler: hasBuiltHandlers ? `${handlerName}.handler` : 'index.handler',
        code: createHandlerCode(`${handlerName}.mjs`),
        memorySize,
        timeout: cdk.Duration.seconds(timeoutSeconds),
        logGroup,
        environment: commonEnv,
      });
      this.table.grantReadWriteData(fn);
      if (needsMapboxSecret) {
        fn.addToRolePolicy(
          new iam.PolicyStatement({
            actions: ['ssm:GetParameter'],
            resources: [
              cdk.Arn.format(
                {
                  service: 'ssm',
                  resource: 'parameter',
                  resourceName: 'when-should-i-travel/mapbox-secret-token',
                },
                this,
              ),
            ],
          }),
        );
      }
      return fn;
    };

    const planTripFn = makeApiLambda('PlanTripFunction', 'planTrip', 512, 10, true);
    const geocodeFn = makeApiLambda('GeocodeFunction', 'geocode', 256, 5, true);
    const userDataFn = makeApiLambda('UserDataFunction', 'userData', 256, 5, false);

    // 5. Versioned HTTP API (/api/v1/*) with Cognito JWT Authorizer & strict throttling
    const jwtAuthorizer = new HttpUserPoolAuthorizer('CognitoJwtAuthorizer', this.userPool, {
      userPoolClients: [userPoolClient],
    });

    this.httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
      apiName: 'when-should-i-travel-api-v1',
      defaultAuthorizer: jwtAuthorizer,
      corsPreflight: {
        allowHeaders: ['Authorization', 'Content-Type'],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.DELETE,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowOrigins: [`https://${props.domainName}`, 'http://localhost:5173'],
      },
    });

    // Apply conservative rate & burst throttling on the $default stage for cost protection
    const defaultStage = this.httpApi.defaultStage?.node.defaultChild as
      | apigwv2.CfnStage
      | undefined;
    if (defaultStage) {
      defaultStage.defaultRouteSettings = {
        throttlingRateLimit: 5,
        throttlingBurstLimit: 10,
      };
    }

    const planIntegration = new HttpLambdaIntegration('PlanTripIntegration', planTripFn);
    const geocodeIntegration = new HttpLambdaIntegration('GeocodeIntegration', geocodeFn);
    const userDataIntegration = new HttpLambdaIntegration('UserDataIntegration', userDataFn);

    this.httpApi.addRoutes({
      path: '/api/v1/plan',
      methods: [apigwv2.HttpMethod.POST],
      integration: planIntegration,
    });
    this.httpApi.addRoutes({
      path: '/api/v1/geocode',
      methods: [apigwv2.HttpMethod.GET],
      integration: geocodeIntegration,
    });
    this.httpApi.addRoutes({
      path: '/api/v1/geocode/reverse',
      methods: [apigwv2.HttpMethod.GET],
      integration: geocodeIntegration,
    });
    this.httpApi.addRoutes({
      path: '/api/v1/user/preferences',
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.PUT],
      integration: userDataIntegration,
    });
    this.httpApi.addRoutes({
      path: '/api/v1/user/favorites',
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: userDataIntegration,
    });
    this.httpApi.addRoutes({
      path: '/api/v1/user/favorites/{id}',
      methods: [apigwv2.HttpMethod.DELETE],
      integration: userDataIntegration,
    });

    // 6. Private S3 Static Hosting + CloudFront (OAC, HTTPS, custom domain, /api/v1/* origin)
    const siteBucket = new s3.Bucket(this, 'FrontendBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const apiDomain = `${this.httpApi.apiId}.execute-api.${this.region}.amazonaws.com`;
    const resolvedCert =
      props.certificate ??
      (props.certificateArn
        ? acm.Certificate.fromCertificateArn(this, 'ImportedCert', props.certificateArn)
        : undefined);

    this.distribution = new cloudfront.Distribution(this, 'SiteDistribution', {
      defaultRootObject: 'index.html',
      ...(resolvedCert
        ? {
            domainNames: [props.domainName],
            certificate: resolvedCert,
            minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
          }
        : {}),
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      additionalBehaviors: {
        '/config.json': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        },
        '/api/v1/*': {
          origin: new origins.HttpOrigin(apiDomain),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
          ttl: cdk.Duration.seconds(0),
        },
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
          ttl: cdk.Duration.seconds(0),
        },
      ],
    });

    // 7. Upload built frontend SPA + runtime /config.json to S3 and invalidate CloudFront
    const runtimeConfigSource = s3deploy.Source.jsonData('config.json', {
      apiBaseUrl: '/api/v1',
      cognitoUserPoolId: this.userPool.userPoolId,
      cognitoClientId: userPoolClient.userPoolClientId,
      cognitoDomain: cognitoDomainHost,
      googleIdpEnabled: Boolean(props.enableGoogleIdp),
      mapboxPublicToken: props.mapboxPublicToken ?? '',
      useMockData: false,
    });

    const deploymentSources: s3deploy.ISource[] = [runtimeConfigSource];
    if (hasBuiltFrontend) {
      deploymentSources.unshift(s3deploy.Source.asset(frontendDistDir));
    }

    new s3deploy.BucketDeployment(this, 'DeployFrontendSite', {
      sources: deploymentSources,
      destinationBucket: siteBucket,
      distribution: this.distribution,
      distributionPaths: ['/*'],
      prune: hasBuiltFrontend,
    });

    // Documented cdk-nag v3 acknowledgments for deliberate minimal-cost serverless trade-offs (<=20 MAUs)
    cdk.Validations.of(this).acknowledge(
      {
        id: 'AwsSolutions-IAM4',
        reason:
          'Standard AWSLambdaBasicExecutionRole managed policy is appropriate for serverless Lambda logging.',
      },
      {
        id: 'AwsSolutions-IAM5',
        reason:
          'Scoped wildcard only on Cognito userpool ARN (to break circular dependency) and CDK-managed S3 BucketDeployment / CrossRegionExport helper roles.',
      },
      {
        id: 'AwsSolutions-L1',
        reason:
          'All four application Lambdas run on Node.js 26 (nodejs26.x); any older runtime belongs strictly to CDK internal deployment custom resources (BucketDeployment / CrossRegionExportReader).',
      },
      {
        id: 'AwsSolutions-S1',
        reason:
          'S3 server access logging omitted to keep monthly cost near $0 for <=20 users; CloudFront provides edge access.',
      },
      {
        id: 'AwsSolutions-CFR1',
        reason:
          'Geo-restriction not enabled so Nordic/Finnish travelers abroad can plan upcoming Finland drives.',
      },
      {
        id: 'AwsSolutions-CFR2',
        reason:
          'AWS WAF (~$5+/mo) intentionally omitted in favor of Cognito JWT auth + API Gateway throttling to keep monthly spend <$1.',
      },
      {
        id: 'AwsSolutions-CFR3',
        reason:
          'CloudFront standard S3 access logging omitted to avoid ongoing S3 storage fees at <=20 MAUs.',
      },
      {
        id: 'AwsSolutions-CFR4',
        reason: 'TLS 1.2+ enforced when custom domain ACM certificate is attached.',
      },
      {
        id: 'AwsSolutions-COG2',
        reason:
          'MFA optional because invited users authenticate via Google OAuth 2.0 (which enforces Google MFA).',
      },
      {
        id: 'AwsSolutions-COG3',
        reason:
          'Cognito Plus tier Advanced Security (~$0.02/MAU with no free tier) omitted to remain inside the $0 Essentials/Lite free tier.',
      },
      {
        id: 'AwsSolutions-COG8',
        reason:
          'Cognito Essentials/Lite tier selected deliberately for the 10,000 free MAU tier (Plus tier has no free tier); invite-only PreSignUp trigger protects access.',
      },
      {
        id: 'AwsSolutions-APIG1',
        reason:
          'HTTP API access logging omitted to keep CloudWatch ingestion minimal; Lambda structured logs capture errors.',
      },
    );

    new cdk.CfnOutput(this, 'SiteUrl', {
      value: `https://${props.domainName}`,
    });
    new cdk.CfnOutput(this, 'CloudFrontDomainName', {
      value: this.distribution.distributionDomainName,
      description:
        'Add a CNAME in ajama.io Route 53 pointing when-should-i-travel.ajama.io to this domain',
    });
    new cdk.CfnOutput(this, 'FrontendBucketName', { value: siteBucket.bucketName });
    new cdk.CfnOutput(this, 'UserPoolId', { value: this.userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'CognitoDomain', { value: cognitoDomainHost });
    new cdk.CfnOutput(this, 'GoogleIdpEnabled', { value: String(Boolean(props.enableGoogleIdp)) });
    new cdk.CfnOutput(this, 'HttpApiUrl', { value: this.httpApi.apiEndpoint });
  }
}
