import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { AwsSolutionsChecks } from 'cdk-nag';
import { describe, expect, it } from 'vitest';
import { AppStack } from '../lib/app-stack.js';
import { CertStack } from '../lib/cert-stack.js';
import { GuardrailsStack } from '../lib/guardrails-stack.js';

describe('AWS CDK serverless stacks', () => {
  it('provisions Node.js 26 app Lambdas, /api/v1 routes, custom domain CloudFront, S3 deployment, and passes cdk-nag v3', () => {
    const app = new cdk.App();
    const certStack = new CertStack(app, 'TestCertStackForApp', {
      env: { account: '111111111111', region: 'us-east-1' },
      crossRegionReferences: true,
      domainName: 'when-should-i-travel.ajama.io',
    });

    const stack = new AppStack(app, 'TestAppStack', {
      env: { account: '111111111111', region: 'eu-north-1' },
      crossRegionReferences: true,
      domainName: 'when-should-i-travel.ajama.io',
      certificate: certStack.certificate,
      backendDistPath: '/nonexistent-inline-fallback',
      frontendDistPath: '/nonexistent-frontend-fallback',
    });

    const template = Template.fromStack(stack);

    // Every application Lambda function (excluding CDK-internal deployment helpers) runs on Node.js 26
    const lambdaResources = template.findResources('AWS::Lambda::Function');
    const appLambdas = Object.entries(lambdaResources).filter(([logicalId]) =>
      /^(PreSignUp|PlanTrip|Geocode|UserData)Function/.test(logicalId),
    );
    expect(appLambdas).toHaveLength(4);
    for (const [, resource] of appLambdas) {
      expect(resource.Properties.Runtime).toBe('nodejs26.x');
    }

    // CloudFront distribution binds custom domain when-should-i-travel.ajama.io with TLS 1.2+
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        Aliases: ['when-should-i-travel.ajama.io'],
        ViewerCertificate: Match.objectLike({
          MinimumProtocolVersion: 'TLSv1.2_2021',
        }),
      },
    });

    // BucketDeployment custom resource uploads frontend + runtime config.json and invalidates CloudFront
    template.hasResourceProperties('Custom::CDKBucketDeployment', {
      DistributionPaths: ['/*'],
    });

    // Versioned API routes exist under /api/v1/*
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: 'POST /api/v1/plan',
      AuthorizationType: 'JWT',
    });
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: 'GET /api/v1/geocode',
      AuthorizationType: 'JWT',
    });
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: 'PUT /api/v1/user/preferences',
      AuthorizationType: 'JWT',
    });

    // Cognito User Pool enables invite-gated self-sign-up + Calcite Hosted UI CSS branding
    template.hasResourceProperties('AWS::Cognito::UserPool', {
      AdminCreateUserConfig: {
        AllowAdminCreateUserOnly: false,
      },
    });
    template.hasResourceProperties('AWS::Cognito::UserPoolUICustomizationAttachment', {
      CSS: Match.stringLikeRegexp('#FD7B41'),
    });

    // Strict cost-protection throttling on HTTP API $default stage
    template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      DefaultRouteSettings: {
        ThrottlingRateLimit: 5,
        ThrottlingBurstLimit: 10,
      },
    });

    // Verify cdk-nag v3 AwsSolutionsChecks produces zero unacknowledged errors
    const report = new AwsSolutionsChecks(stack, { verbose: true }).validateScope(stack);
    const errors = report.violations.filter((v) => v.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('attaches Google IdP to Cognito WebClient with explicit dependency when enableGoogleIdp is true', () => {
    const app = new cdk.App();
    const stack = new AppStack(app, 'TestGoogleIdpAppStack', {
      env: { account: '111111111111', region: 'eu-north-1' },
      domainName: 'when-should-i-travel.ajama.io',
      enableGoogleIdp: true,
      backendDistPath: '/nonexistent-inline-fallback',
      frontendDistPath: '/nonexistent-frontend-fallback',
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::Cognito::UserPoolIdentityProvider', {
      ProviderName: 'Google',
      ProviderType: 'Google',
    });
    template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      SupportedIdentityProviders: ['COGNITO', 'Google'],
    });

    const report = new AwsSolutionsChecks(stack, { verbose: true }).validateScope(stack);
    const errors = report.violations.filter((v) => v.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('provisions us-east-1 DNS-validated ACM certificate without creating a Route 53 hosted zone', () => {
    const app = new cdk.App();
    const stack = new CertStack(app, 'TestCertStack', {
      env: { account: '111111111111', region: 'us-east-1' },
      domainName: 'when-should-i-travel.ajama.io',
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::CertificateManager::Certificate', {
      DomainName: 'when-should-i-travel.ajama.io',
      ValidationMethod: 'DNS',
    });
    template.resourceCountIs('AWS::Route53::HostedZone', 0);
  });

  it('provisions AWS Budgets cost alerts for $5/month guardrail', () => {
    const app = new cdk.App();
    const stack = new GuardrailsStack(app, 'TestGuardrailsStack', {
      env: { account: '111111111111', region: 'us-east-1' },
      monthlyLimitUsd: 5,
      alertEmail: 'alerts@ajama.io',
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: {
        BudgetType: 'COST',
        TimeUnit: 'MONTHLY',
        BudgetLimit: {
          Amount: 5,
          Unit: 'USD',
        },
      },
    });
  });
});
