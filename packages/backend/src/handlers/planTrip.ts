import { PlanTripRequestSchema } from '@when-should-i-travel/shared';
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';
import { getBackendEnv } from '../config/env.js';
import { createProviders } from '../providers/factory.js';
import type { ProviderBundle } from '../providers/types.js';
import { executePlanTrip } from '../services/planTrip.js';
import { type AppRepository, DynamoAppRepository } from '../services/repository.js';
import { jsonResponse, requireActiveUser } from './auth.js';

export async function handlePlanTripRequest(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
  repo: AppRepository,
  providers: ProviderBundle = createProviders(),
): Promise<APIGatewayProxyStructuredResultV2> {
  const auth = await requireActiveUser(event, repo);
  if ('errorResponse' in auth) return auth.errorResponse;

  const env = getBackendEnv();
  const withinQuota = await repo.incrementDailyQuota(auth.user.sub, 'PLAN', env.DAILY_PLAN_QUOTA);
  if (!withinQuota) {
    return jsonResponse(429, {
      error: 'DAILY_QUOTA_EXCEEDED',
      message: 'Daily trip planning quota reached. Please try again tomorrow.',
    });
  }

  let parsedBody: unknown;
  try {
    parsedBody = event.body ? JSON.parse(event.body) : {};
  } catch {
    return jsonResponse(400, {
      error: 'INVALID_JSON',
      message: 'Request body must be valid JSON.',
    });
  }

  const validated = PlanTripRequestSchema.safeParse(parsedBody);
  if (!validated.success) {
    return jsonResponse(400, {
      error: 'VALIDATION_ERROR',
      issues: validated.error.issues,
    });
  }

  try {
    const plan = await executePlanTrip(validated.data, providers);
    return jsonResponse(200, plan);
  } catch (error) {
    console.error('Trip planning error:', error);
    return jsonResponse(502, {
      error: 'PLANNING_FAILED',
      message: error instanceof Error ? error.message : 'Unable to evaluate route right now.',
    });
  }
}

const defaultRepo = new DynamoAppRepository();

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  return handlePlanTripRequest(event, defaultRepo);
}
