import {
  AdminLinkProviderForUserCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import type { PreSignUpTriggerEvent } from 'aws-lambda';
import { getBackendEnv } from '../config/env.js';
import { type AppRepository, DynamoAppRepository } from '../services/repository.js';

export interface CognitoLinker {
  findExistingUserByEmail(userPoolId: string, email: string): Promise<string | null>;
  linkExternalProvider(params: {
    userPoolId: string;
    destinationUsername: string;
    providerName: string;
    providerUserId: string;
  }): Promise<void>;
}

function createAwsCognitoLinker(): CognitoLinker {
  const env = getBackendEnv();
  const client = new CognitoIdentityProviderClient({ region: env.AWS_REGION });

  return {
    async findExistingUserByEmail(userPoolId: string, email: string): Promise<string | null> {
      const response = await client.send(
        new ListUsersCommand({
          UserPoolId: userPoolId,
          Filter: `email = "${email}"`,
          Limit: 1,
        }),
      );
      return response.Users?.[0]?.Username ?? null;
    },

    async linkExternalProvider({
      userPoolId,
      destinationUsername,
      providerName,
      providerUserId,
    }): Promise<void> {
      await client.send(
        new AdminLinkProviderForUserCommand({
          UserPoolId: userPoolId,
          DestinationUser: {
            ProviderName: 'Cognito',
            ProviderAttributeValue: destinationUsername,
          },
          SourceUser: {
            ProviderName: providerName,
            ProviderAttributeName: 'Cognito_Subject',
            ProviderAttributeValue: providerUserId,
          },
        }),
      );
    },
  };
}

/**
 * Core Pre Sign-Up logic exported for unit testing:
 * 1. Enforces invite-only allowlist in DynamoDB (rejects uninvited or DISABLED emails).
 * 2. Links Google social IdP sign-ins to existing invited Cognito profiles for one consistent identity.
 */
export async function handlePreSignUp(
  event: PreSignUpTriggerEvent,
  repo: AppRepository,
  linker: CognitoLinker,
): Promise<PreSignUpTriggerEvent> {
  // Always allow admin-created users
  if (event.triggerSource === 'PreSignUp_AdminCreateUser') {
    return event;
  }

  const rawEmail = event.request.userAttributes.email?.trim().toLowerCase();
  if (!rawEmail) {
    throw new Error('AccessDenied: A verified email address is required.');
  }

  const invite = await repo.getInvite(rawEmail);
  if (!invite) {
    throw new Error('AccessDenied: This application is invite-only.');
  }

  if (invite.status === 'DISABLED') {
    throw new Error('AccessDenied: This account has been disabled.');
  }

  if (event.triggerSource === 'PreSignUp_ExternalProvider') {
    const [providerName, ...rest] = event.userName.split('_');
    const providerUserId = rest.join('_');
    const normalizedProvider =
      providerName?.toLowerCase() === 'google' ? 'Google' : (providerName ?? 'Google');

    const existingUsername = await linker.findExistingUserByEmail(event.userPoolId, rawEmail);
    if (existingUsername && providerUserId) {
      await linker.linkExternalProvider({
        userPoolId: event.userPoolId,
        destinationUsername: existingUsername,
        providerName: normalizedProvider,
        providerUserId,
      });
    }
    event.response.autoConfirmUser = true;
    event.response.autoVerifyEmail = true;
  }

  await repo.markInviteAccepted(rawEmail, event.userName);
  return event;
}

const defaultRepo = new DynamoAppRepository();
const defaultLinker = createAwsCognitoLinker();

export async function handler(event: PreSignUpTriggerEvent): Promise<PreSignUpTriggerEvent> {
  return handlePreSignUp(event, defaultRepo, defaultLinker);
}
