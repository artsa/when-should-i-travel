export interface RuntimeAppConfig {
  apiBaseUrl: string;
  cognitoUserPoolId: string;
  cognitoClientId: string;
  cognitoDomain: string;
  googleIdpEnabled: boolean;
  mapboxPublicToken: string;
  useMockData: boolean;
}

let cachedConfig: RuntimeAppConfig | null = null;

function buildFallbackFromViteEnv(): RuntimeAppConfig {
  const cognitoClientId = (import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined) ?? '';
  const rawMock = import.meta.env.VITE_USE_MOCK_DATA as string | undefined;
  const useMockData = rawMock === 'true' ? true : rawMock === 'false' ? false : !cognitoClientId;

  return {
    apiBaseUrl: (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1',
    cognitoUserPoolId: (import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined) ?? '',
    cognitoClientId,
    cognitoDomain: (import.meta.env.VITE_COGNITO_DOMAIN as string | undefined) ?? '',
    googleIdpEnabled: (import.meta.env.VITE_ENABLE_GOOGLE_IDP as string | undefined) === 'true',
    mapboxPublicToken: (import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN as string | undefined) ?? '',
    useMockData,
  };
}

/**
 * Loads `/config.json` emitted into S3 by CDK at deploy time.
 * Falls back cleanly to `import.meta.env.VITE_*` in local Vite dev, Vitest, and Playwright preview.
 */
export async function loadRuntimeConfig(): Promise<RuntimeAppConfig> {
  const fallback = buildFallbackFromViteEnv();
  // Keep explicit mock mode deterministic (e.g. Playwright WebKit CI smoke runs)
  if (import.meta.env.VITE_USE_MOCK_DATA === 'true') {
    cachedConfig = fallback;
    return fallback;
  }

  try {
    const response = await fetch('/config.json', { cache: 'no-store' });
    if (!response.ok) {
      cachedConfig = fallback;
      return fallback;
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      cachedConfig = fallback;
      return fallback;
    }
    const data = (await response.json()) as Partial<RuntimeAppConfig>;
    cachedConfig = {
      apiBaseUrl: data.apiBaseUrl ?? fallback.apiBaseUrl,
      cognitoUserPoolId: data.cognitoUserPoolId ?? fallback.cognitoUserPoolId,
      cognitoClientId: data.cognitoClientId ?? fallback.cognitoClientId,
      cognitoDomain: data.cognitoDomain ?? fallback.cognitoDomain,
      googleIdpEnabled: data.googleIdpEnabled ?? fallback.googleIdpEnabled,
      mapboxPublicToken: data.mapboxPublicToken || fallback.mapboxPublicToken,
      useMockData: data.useMockData ?? !data.cognitoClientId,
    };
    return cachedConfig;
  } catch {
    cachedConfig = fallback;
    return fallback;
  }
}

export function getRuntimeConfig(): RuntimeAppConfig {
  if (!cachedConfig) {
    cachedConfig = buildFallbackFromViteEnv();
  }
  return cachedConfig;
}
