import type { PreSignUpTriggerEvent } from 'aws-lambda';
import { describe, expect, it, vi } from 'vitest';
import { InMemoryAppRepository } from '../services/repository.js';
import { type CognitoLinker, handlePreSignUp } from './preSignUp.js';

function makePreSignUpEvent(
  email: string,
  triggerSource: PreSignUpTriggerEvent['triggerSource'],
): PreSignUpTriggerEvent {
  return {
    version: '1',
    region: 'eu-north-1',
    userPoolId: 'eu-north-1_TEST',
    userName: 'Google_1234567890',
    triggerSource,
    callerContext: { awsSdkVersion: '3', clientId: 'test-client' },
    request: {
      userAttributes: { email },
    },
    response: {
      autoConfirmUser: false,
      autoVerifyEmail: false,
      autoVerifyPhone: false,
    },
  };
}

describe('preSignUp Cognito trigger', () => {
  const noopLinker: CognitoLinker = {
    findExistingUserByEmail: vi.fn(async () => null),
    linkExternalProvider: vi.fn(async () => undefined),
  };

  it('blocks uninvited users from signing in with Google', async () => {
    const repo = new InMemoryAppRepository();
    const event = makePreSignUpEvent('stranger@gmail.com', 'PreSignUp_ExternalProvider');

    await expect(handlePreSignUp(event, repo, noopLinker)).rejects.toThrow('invite-only');
  });

  it('blocks DISABLED users even if previously invited', async () => {
    const repo = new InMemoryAppRepository();
    repo.invites.set('revoked@gmail.com', {
      email: 'revoked@gmail.com',
      status: 'DISABLED',
      invitedBy: 'admin',
      invitedAt: '2026-12-01T00:00:00Z',
    });
    const event = makePreSignUpEvent('revoked@gmail.com', 'PreSignUp_ExternalProvider');

    await expect(handlePreSignUp(event, repo, noopLinker)).rejects.toThrow('disabled');
  });

  it('allows invited Google users, links existing local profiles, and marks invite accepted', async () => {
    const repo = new InMemoryAppRepository();
    repo.invites.set('friend@gmail.com', {
      email: 'friend@gmail.com',
      status: 'PENDING',
      invitedBy: 'admin',
      invitedAt: '2026-12-01T00:00:00Z',
    });

    const linkExternalProvider = vi.fn(async () => undefined);
    const linker: CognitoLinker = {
      findExistingUserByEmail: vi.fn(async () => 'existing-local-user'),
      linkExternalProvider,
    };

    const event = makePreSignUpEvent('Friend@Gmail.com', 'PreSignUp_ExternalProvider');
    const result = await handlePreSignUp(event, repo, linker);

    expect(result.response.autoConfirmUser).toBe(true);
    expect(result.response.autoVerifyEmail).toBe(true);
    expect(linkExternalProvider).toHaveBeenCalledWith({
      userPoolId: 'eu-north-1_TEST',
      destinationUsername: 'existing-local-user',
      providerName: 'Google',
      providerUserId: '1234567890',
    });
    expect((await repo.getInvite('friend@gmail.com'))?.status).toBe('ACCEPTED');
  });
});
