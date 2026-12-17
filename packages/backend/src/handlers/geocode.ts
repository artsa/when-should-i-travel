import { LanguageSchema } from '@when-should-i-travel/shared';
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';
import { getBackendEnv } from '../config/env.js';
import { createProviders } from '../providers/factory.js';
import { type AppRepository, DynamoAppRepository } from '../services/repository.js';
import { jsonResponse, requireActiveUser } from './auth.js';

export async function handleGeocodeRequest(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
  repo: AppRepository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const auth = await requireActiveUser(event, repo);
  if ('errorResponse' in auth) return auth.errorResponse;

  const env = getBackendEnv();
  const withinQuota = await repo.incrementDailyQuota(auth.user.sub, 'GEO', env.DAILY_GEOCODE_QUOTA);
  if (!withinQuota) {
    return jsonResponse(429, {
      error: 'DAILY_QUOTA_EXCEEDED',
      message: 'Daily address search quota reached. Please try again tomorrow.',
    });
  }

  const providers = createProviders();
  const langParsed = LanguageSchema.safeParse(event.queryStringParameters?.lang ?? 'fi');
  const language = langParsed.success ? langParsed.data : 'fi';
  const rawPath = event.rawPath;

  if (rawPath.endsWith('/reverse')) {
    const lat = Number(event.queryStringParameters?.lat);
    const lon = Number(event.queryStringParameters?.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      return jsonResponse(400, {
        error: 'INVALID_COORDINATES',
        message: 'Valid lat & lon required.',
      });
    }
    const suggestion = await providers.geocoding.reverseGeocode({ lat, lon }, language);
    return jsonResponse(200, { apiVersion: 'v1', result: suggestion });
  }

  const query = event.queryStringParameters?.q ?? '';
  const suggestions = await providers.geocoding.autocomplete(query, language);
  return jsonResponse(200, { apiVersion: 'v1', suggestions });
}

const defaultRepo = new DynamoAppRepository();

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  return handleGeocodeRequest(event, defaultRepo);
}
