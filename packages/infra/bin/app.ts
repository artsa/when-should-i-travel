import * as cdk from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { AppStack } from '../lib/app-stack.ts';
import { CertStack } from '../lib/cert-stack.ts';
import { GuardrailsStack } from '../lib/guardrails-stack.ts';

const app = new cdk.App();

const account = process.env.CDK_DEFAULT_ACCOUNT ?? '111111111111';
const domainName = String(app.node.tryGetContext('appDomain') ?? 'when-should-i-travel.ajama.io');
const certificateArn =
  process.env.CLOUDFRONT_CERT_ARN ??
  (app.node.tryGetContext('certificateArn') as string | undefined);
const enableGoogleIdp =
  process.env.ENABLE_GOOGLE_IDP === 'true' ||
  Boolean(app.node.tryGetContext('enableGoogleIdp') ?? false);
const mapboxPublicToken = process.env.VITE_MAPBOX_PUBLIC_TOKEN ?? '';
const budgetMonthlyLimitUsd = Number(
  process.env.BUDGET_MONTHLY_LIMIT_USD ?? app.node.tryGetContext('budgetMonthlyLimitUsd') ?? 5,
);
const budgetAlertEmail = String(
  process.env.BUDGET_ALERT_EMAIL ?? app.node.tryGetContext('budgetAlertEmail') ?? 'alerts@ajama.io',
);

const certStack = new CertStack(app, 'WhenShouldITravelCertStack', {
  env: { account, region: 'us-east-1' },
  crossRegionReferences: true,
  domainName,
});

new AppStack(app, 'WhenShouldITravelAppStack', {
  env: { account, region: 'eu-north-1' },
  crossRegionReferences: true,
  domainName,
  certificate: certificateArn ? undefined : certStack.certificate,
  certificateArn,
  enableGoogleIdp,
  mapboxPublicToken,
});

new GuardrailsStack(app, 'WhenShouldITravelGuardrailsStack', {
  env: { account, region: 'us-east-1' },
  monthlyLimitUsd: budgetMonthlyLimitUsd,
  alertEmail: budgetAlertEmail,
});

cdk.Validations.of(app).addPlugins(new AwsSolutionsChecks(app, { verbose: true }));
