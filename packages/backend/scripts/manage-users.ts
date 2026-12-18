#!/usr/bin/env node
/**
 * Admin CLI to invite, disable, re-enable, and list users in DynamoDB + AWS Cognito.
 *
 * Usage (Node 26 native TypeScript execution):
 *   node scripts/manage-users.ts invite user@gmail.com
 *   node scripts/manage-users.ts disable user@gmail.com --reason "Access revoked"
 *   node scripts/manage-users.ts enable user@gmail.com
 *   node scripts/manage-users.ts list
 *
 * Required env vars:
 *   AWS_REGION (default: eu-north-1)
 *   TABLE_NAME (default: WhenShouldITravelTable)
 *   COGNITO_USER_POOL_ID (optional for invite; recommended for disable/enable to revoke Cognito tokens)
 */
import {
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminUserGlobalSignOutCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand,
  ScanCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';

const region = process.env.AWS_REGION ?? 'eu-north-1';
const tableName = process.env.TABLE_NAME ?? 'WhenShouldITravelTable';
const userPoolId = process.env.COGNITO_USER_POOL_ID;

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }));
const cognito = new CognitoIdentityProviderClient({ region });

async function findCognitoUsernamesByEmail(email: string): Promise<string[]> {
  if (!userPoolId) return [];
  const res = await cognito.send(
    new ListUsersCommand({
      UserPoolId: userPoolId,
      Filter: `email = "${email}"`,
    }),
  );
  return (res.Users ?? [])
    .map((user) => user.Username)
    .filter((name): name is string => Boolean(name));
}

async function inviteUser(email: string, sendTempPassword: boolean): Promise<void> {
  const normalized = email.trim().toLowerCase();
  await doc.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        PK: `INVITE#${normalized}`,
        SK: 'META',
        email: normalized,
        status: 'PENDING',
        invitedBy: process.env.USER ?? 'admin',
        invitedAt: new Date().toISOString(),
      },
    }),
  );

  if (sendTempPassword) {
    if (!userPoolId) {
      throw new Error('COGNITO_USER_POOL_ID must be set when using --send-temp-password.');
    }
    const existing = await findCognitoUsernamesByEmail(normalized);
    if (existing.length === 0) {
      await cognito.send(
        new AdminCreateUserCommand({
          UserPoolId: userPoolId,
          Username: normalized,
          DesiredDeliveryMediums: ['EMAIL'],
          UserAttributes: [
            { Name: 'email', Value: normalized },
            { Name: 'email_verified', Value: 'true' },
          ],
        }),
      );
      console.info(`Created Cognito user for ${normalized} and emailed a temporary password.`);
    } else {
      console.info(`Cognito user already exists for ${normalized}; skipping AdminCreateUser.`);
    }
    return;
  }

  console.info(
    `Invited ${normalized} (status: PENDING). They can now sign in with Google (if enabled) or click "First time? Create password (invited)" on the login screen.`,
  );
}

async function disableUser(email: string, reason: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  await doc.send(
    new UpdateCommand({
      TableName: tableName,
      Key: { PK: `INVITE#${normalized}`, SK: 'META' },
      UpdateExpression:
        'SET #status = :disabled, email = :email, disabledAt = :now, disabledReason = :reason',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':disabled': 'DISABLED',
        ':email': normalized,
        ':now': new Date().toISOString(),
        ':reason': reason,
      },
    }),
  );

  const usernames = await findCognitoUsernamesByEmail(normalized);
  for (const username of usernames) {
    if (!userPoolId) continue;
    await cognito.send(new AdminDisableUserCommand({ UserPoolId: userPoolId, Username: username }));
    await cognito.send(
      new AdminUserGlobalSignOutCommand({ UserPoolId: userPoolId, Username: username }),
    );
    console.info(`Disabled Cognito user ${username} and revoked active refresh tokens.`);
  }

  console.info(`Disabled ${normalized} in DynamoDB (API /api/v1/* will immediately return 403).`);
}

async function enableUser(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  await doc.send(
    new UpdateCommand({
      TableName: tableName,
      Key: { PK: `INVITE#${normalized}`, SK: 'META' },
      UpdateExpression: 'SET #status = :accepted REMOVE disabledAt, disabledReason',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':accepted': 'ACCEPTED' },
    }),
  );

  const usernames = await findCognitoUsernamesByEmail(normalized);
  for (const username of usernames) {
    if (!userPoolId) continue;
    await cognito.send(new AdminEnableUserCommand({ UserPoolId: userPoolId, Username: username }));
    console.info(`Re-enabled Cognito user ${username}.`);
  }

  console.info(`Re-enabled ${normalized}.`);
}

async function listUsers(): Promise<void> {
  const res = await doc.send(
    new ScanCommand({
      TableName: tableName,
      FilterExpression: 'begins_with(PK, :prefix) AND SK = :meta',
      ExpressionAttributeValues: { ':prefix': 'INVITE#', ':meta': 'META' },
    }),
  );
  const items = res.Items ?? [];
  if (items.length === 0) {
    console.info('No invited users found.');
    return;
  }
  for (const item of items) {
    console.info(
      `${String(item.email ?? item.PK).padEnd(36)} | ${String(item.status).padEnd(10)} | invited ${String(item.invitedAt ?? '')}`,
    );
  }
}

const [, , command, emailArg, ...rest] = process.argv;

if (command === 'invite' && emailArg) {
  await inviteUser(emailArg, rest.includes('--send-temp-password'));
} else if (command === 'disable' && emailArg) {
  const reasonIdx = rest.indexOf('--reason');
  const reason =
    reasonIdx >= 0 && rest[reasonIdx + 1] ? String(rest[reasonIdx + 1]) : 'Disabled by admin';
  await disableUser(emailArg, reason);
} else if (command === 'enable' && emailArg) {
  await enableUser(emailArg);
} else if (command === 'list') {
  await listUsers();
} else {
  console.error(
    'Usage: node scripts/manage-users.ts <invite|disable|enable|list> [email] [--send-temp-password] [--reason "..."]',
  );
  process.exit(1);
}
