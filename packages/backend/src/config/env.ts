import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { z } from 'zod';

const BackendEnvSchema = z.object({
  AWS_REGION: z.string().default('eu-north-1'),
  TABLE_NAME: z.string().default('WhenShouldITravelTable'),
  ROUTING_PROVIDER: z.enum(['mapbox', 'mock']).default('mapbox'),
  USE_MOCK_PROVIDERS: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
  MAPBOX_SECRET_TOKEN: z.string().optional(),
  MAPBOX_TOKEN_SSM_PARAM: z.string().default('/when-should-i-travel/mapbox-secret-token'),
  DIGITRAFFIC_USER: z.string().default('when-should-i-travel/1.0 (ajama.io)'),
  DAILY_PLAN_QUOTA: z.coerce.number().int().positive().default(60),
  DAILY_GEOCODE_QUOTA: z.coerce.number().int().positive().default(200),
});

export type BackendEnv = z.infer<typeof BackendEnvSchema>;

let cachedEnv: BackendEnv | null = null;
const cachedSecrets = new Map<string, string>();
let ssmClient: SSMClient | null = null;

export function getBackendEnv(): BackendEnv {
  if (!cachedEnv) {
    cachedEnv = BackendEnvSchema.parse(process.env);
  }
  return cachedEnv;
}

export async function getMapboxSecretToken(): Promise<string> {
  const env = getBackendEnv();
  if (env.MAPBOX_SECRET_TOKEN) {
    return env.MAPBOX_SECRET_TOKEN;
  }

  const cached = cachedSecrets.get(env.MAPBOX_TOKEN_SSM_PARAM);
  if (cached) {
    return cached;
  }

  if (!ssmClient) {
    ssmClient = new SSMClient({ region: env.AWS_REGION });
  }

  const response = await ssmClient.send(
    new GetParameterCommand({
      Name: env.MAPBOX_TOKEN_SSM_PARAM,
      WithDecryption: true,
    }),
  );

  const value = response.Parameter?.Value;
  if (!value) {
    throw new Error(`Missing Mapbox token in SSM parameter ${env.MAPBOX_TOKEN_SSM_PARAM}`);
  }
  cachedSecrets.set(env.MAPBOX_TOKEN_SSM_PARAM, value);
  return value;
}
