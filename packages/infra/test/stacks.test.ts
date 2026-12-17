import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { AwsSolutionsChecks } from 'cdk-nag';
import { describe, expect, it } from 'vitest';
import { AppStack } from '../lib/app-stack.js';
import { CertStack } from '../lib/cert-stack.js';
import { GuardrailsStack } from '../lib/guardrails-stack.js';

describe('AWS CDK serverless stacks', () => {
  it('provisions Node.js 26 Lambdas, /api/v1 routes, throttling, and passes cdk-nag v3', () => {
    const app = new cdk.App();
    const stack = new AppStack(app, 'TestAppStack', {
      env: { account: '111111111111', region: 'eu-north-1' },
      domainName: 'when-should-i-travel.ajama.io',
      backendDistPath: '/nonexistent-inline-fallback',
    });

    const template = Template.fromStack(stack);

    // Every Lambda function runs on Node.js 26
    template.allResourcesProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs26.x',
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
