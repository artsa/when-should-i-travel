import { CreateFavoriteRouteSchema, UserPreferencesSchema } from '@when-should-i-travel/shared';
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';
import { type AppRepository, DynamoAppRepository } from '../services/repository.js';
import { jsonResponse, requireActiveUser } from './auth.js';

export async function handleUserDataRequest(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
  repo: AppRepository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const auth = await requireActiveUser(event, repo);
  if ('errorResponse' in auth) return auth.errorResponse;

  const method = event.requestContext.http.method.toUpperCase();
  const path = event.rawPath;

  if (path.endsWith('/preferences')) {
    if (method === 'GET') {
      const preferences = await repo.getPreferences(auth.user.sub);
      return jsonResponse(200, { apiVersion: 'v1', preferences });
    }
    if (method === 'PUT') {
      let body: unknown;
      try {
        body = event.body ? JSON.parse(event.body) : {};
      } catch {
        return jsonResponse(400, { error: 'INVALID_JSON' });
      }
      const parsed = UserPreferencesSchema.safeParse(body);
      if (!parsed.success) {
        return jsonResponse(400, { error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }
      const saved = await repo.savePreferences(auth.user.sub, parsed.data);
      return jsonResponse(200, { apiVersion: 'v1', preferences: saved });
    }
  }

  if (path.includes('/favorites')) {
    if (method === 'GET') {
      const favorites = await repo.listFavorites(auth.user.sub);
      return jsonResponse(200, { apiVersion: 'v1', favorites });
    }
    if (method === 'POST') {
      let body: unknown;
      try {
        body = event.body ? JSON.parse(event.body) : {};
      } catch {
        return jsonResponse(400, { error: 'INVALID_JSON' });
      }
      const parsed = CreateFavoriteRouteSchema.safeParse(body);
      if (!parsed.success) {
        return jsonResponse(400, { error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }
      try {
        const favorite = await repo.createFavorite(auth.user.sub, parsed.data);
        return jsonResponse(201, { apiVersion: 'v1', favorite });
      } catch (error) {
        return jsonResponse(400, {
          error: 'FAVORITE_LIMIT',
          message: error instanceof Error ? error.message : 'Unable to save favorite route.',
        });
      }
    }
    if (method === 'DELETE') {
      const favoriteId = event.pathParameters?.id ?? path.split('/').pop();
      if (!favoriteId || favoriteId === 'favorites') {
        return jsonResponse(400, { error: 'MISSING_ID' });
      }
      await repo.deleteFavorite(auth.user.sub, favoriteId);
      return jsonResponse(204, {});
    }
  }

  return jsonResponse(404, { error: 'NOT_FOUND' });
}

const defaultRepo = new DynamoAppRepository();

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  return handleUserDataRequest(event, defaultRepo);
}
