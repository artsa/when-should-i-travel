import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';
import type { AppRepository } from '../services/repository.js';

export interface AuthenticatedUser {
  sub: string;
  email?: string;
}

export function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(body),
  };
}

/**
 * Extracts verified Cognito JWT claims and immediately rejects disabled users
 * even if their short-lived access token has not yet expired.
 */
export async function requireActiveUser(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
  repo: AppRepository,
): Promise<{ user: AuthenticatedUser } | { errorResponse: APIGatewayProxyStructuredResultV2 }> {
  const claims = event.requestContext.authorizer?.jwt?.claims;
  const sub = claims?.sub ? String(claims.sub) : '';
  const email = claims?.email ? String(claims.email).toLowerCase() : undefined;

  if (!sub) {
    return {
      errorResponse: jsonResponse(401, {
        error: 'UNAUTHORIZED',
        message: 'Valid Cognito access token required.',
      }),
    };
  }

  const disabled = await repo.isUserDisabled(email);
  if (disabled) {
    return {
      errorResponse: jsonResponse(403, {
        error: 'USER_DISABLED',
        message: 'This account has been disabled by an administrator.',
      }),
    };
  }

  return { user: { sub, email } };
}
