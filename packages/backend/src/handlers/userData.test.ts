import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { describe, expect, it } from 'vitest';
import { InMemoryAppRepository } from '../services/repository.js';
import { handleUserDataRequest } from './userData.js';

function makeApiEvent(options: {
  method: string;
  path: string;
  body?: unknown;
  email?: string;
  sub?: string;
  pathParameters?: Record<string, string>;
}): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    rawPath: options.path,
    pathParameters: options.pathParameters,
    body: options.body ? JSON.stringify(options.body) : undefined,
    requestContext: {
      http: { method: options.method, path: options.path },
      authorizer: {
        jwt: {
          claims: {
            sub: options.sub ?? 'user-1',
            email: options.email ?? 'active@ajama.io',
          },
          scopes: [],
        },
      },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

describe('userData /api/v1/user/* handler', () => {
  it('immediately rejects disabled users with 403 even with a valid JWT', async () => {
    const repo = new InMemoryAppRepository();
    repo.invites.set('blocked@ajama.io', {
      email: 'blocked@ajama.io',
      status: 'DISABLED',
      invitedBy: 'admin',
      invitedAt: '2026-12-01T00:00:00Z',
    });

    const response = await handleUserDataRequest(
      makeApiEvent({
        method: 'GET',
        path: '/api/v1/user/preferences',
        email: 'blocked@ajama.io',
      }),
      repo,
    );

    expect(response.statusCode).toBe(403);
    expect(JSON.parse(response.body ?? '{}').error).toBe('USER_DISABLED');
  });

  it('persists preferences including earliestStartTime and latestArrivalTime', async () => {
    const repo = new InMemoryAppRepository();

    const saveRes = await handleUserDataRequest(
      makeApiEvent({
        method: 'PUT',
        path: '/api/v1/user/preferences',
        body: {
          language: 'en',
          theme: 'dark',
          horizonHours: 12,
          earliestStartTime: '08:00',
          latestArrivalTime: '22:00',
          toggles: {
            avoidDark: true,
            strictIceSnow: true,
            includeMinorDisruptions: false,
          },
        },
      }),
      repo,
    );
    expect(saveRes.statusCode).toBe(200);

    const getRes = await handleUserDataRequest(
      makeApiEvent({ method: 'GET', path: '/api/v1/user/preferences' }),
      repo,
    );
    const parsed = JSON.parse(getRes.body ?? '{}');
    expect(parsed.apiVersion).toBe('v1');
    expect(parsed.preferences.earliestStartTime).toBe('08:00');
    expect(parsed.preferences.latestArrivalTime).toBe('22:00');
    expect(parsed.preferences.toggles.avoidDark).toBe(true);
  });

  it('creates, lists, and deletes favorite routes', async () => {
    const repo = new InMemoryAppRepository();

    const createRes = await handleUserDataRequest(
      makeApiEvent({
        method: 'POST',
        path: '/api/v1/user/favorites',
        body: {
          name: 'Work commute',
          origin: { label: 'Helsinki', lat: 60.17, lon: 24.94 },
          destination: { label: 'Tampere', lat: 61.5, lon: 23.76 },
        },
      }),
      repo,
    );
    expect(createRes.statusCode).toBe(201);
    const created = JSON.parse(createRes.body ?? '{}').favorite;

    const listRes = await handleUserDataRequest(
      makeApiEvent({ method: 'GET', path: '/api/v1/user/favorites' }),
      repo,
    );
    expect(JSON.parse(listRes.body ?? '{}').favorites).toHaveLength(1);

    const delRes = await handleUserDataRequest(
      makeApiEvent({
        method: 'DELETE',
        path: `/api/v1/user/favorites/${created.id}`,
        pathParameters: { id: created.id },
      }),
      repo,
    );
    expect(delRes.statusCode).toBe(204);

    const afterDel = await handleUserDataRequest(
      makeApiEvent({ method: 'GET', path: '/api/v1/user/favorites' }),
      repo,
    );
    expect(JSON.parse(afterDel.body ?? '{}').favorites).toHaveLength(0);
  });
});
