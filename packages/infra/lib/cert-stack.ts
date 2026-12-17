import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import type { Construct } from 'constructs';

export interface CertStackProps extends cdk.StackProps {
  domainName: string;
}

/**
 * Deployed in us-east-1 (required by Amazon CloudFront).
 * Uses DNS validation without creating a Route 53 hosted zone so the existing
 * ajama.io AWS account hosts the two CNAME records at $0 incremental cost.
 */
export class CertStack extends cdk.Stack {
  readonly certificate: acm.Certificate;

  constructor(scope: Construct, id: string, props: CertStackProps) {
    super(scope, id, props);

    this.certificate = new acm.Certificate(this, 'SiteCertificate', {
      domainName: props.domainName,
      validation: acm.CertificateValidation.fromDns(),
    });

    new cdk.CfnOutput(this, 'CertificateArn', {
      value: this.certificate.certificateArn,
      description: 'us-east-1 ACM Certificate ARN for CloudFront',
    });
  }
}
