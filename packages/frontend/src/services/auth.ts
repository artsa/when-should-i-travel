export interface AuthSession {
  accessToken: string;
  email: string;
  isMock: boolean;
}

const SESSION_KEY = 'wsit_auth_session_v1';
const PKCE_VERIFIER_KEY = 'wsit_pkce_verifier';

export function isMockModeEnabled(): boolean {
  const raw = import.meta.env.VITE_USE_MOCK_DATA;
  // Default to mock preview mode when Cognito is not yet configured locally
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return !import.meta.env.VITE_COGNITO_CLIENT_ID;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const verifier = base64UrlEncode(bytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge };
}

export function loadStoredSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

function saveStoredSession(session: AuthSession): void {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearStoredSession(): void {
  sessionStorage.removeItem(SESSION_KEY);
}

export function createDemoSession(): AuthSession {
  const session: AuthSession = {
    accessToken: 'mock-local-token',
    email: 'winter.driver@ajama.io',
    isMock: true,
  };
  saveStoredSession(session);
  return session;
}

/**
 * Initiates Cognito Hosted UI OAuth2 Authorization Code + PKCE flow
 * (optionally jumping directly into Google Sign-In).
 */
export async function startCognitoLogin(provider?: 'Google'): Promise<void> {
  const domain = import.meta.env.VITE_COGNITO_DOMAIN;
  const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
  if (!domain || !clientId) {
    throw new Error('Cognito environment variables are not configured.');
  }

  const { verifier, challenge } = await generatePkcePair();
  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);

  const redirectUri = `${window.location.origin}/auth/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    scope: 'openid email profile',
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });
  if (provider) {
    params.set('identity_provider', provider);
  }

  window.location.assign(`https://${domain}/oauth2/authorize?${params.toString()}`);
}

/**
 * Exchanges Cognito authorization code for tokens on `/auth/callback`.
 */
export async function handleOAuthCallbackIfPresent(): Promise<{
  session: AuthSession | null;
  error: string | null;
}> {
  if (!window.location.pathname.endsWith('/auth/callback')) {
    return { session: null, error: null };
  }

  const params = new URLSearchParams(window.location.search);
  const errorDesc = params.get('error_description') ?? params.get('error');
  if (errorDesc) {
    window.history.replaceState({}, '', '/');
    return { session: null, error: errorDesc };
  }

  const code = params.get('code');
  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  const domain = import.meta.env.VITE_COGNITO_DOMAIN;
  const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;

  if (!code || !verifier || !domain || !clientId) {
    window.history.replaceState({}, '', '/');
    return { session: null, error: null };
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    redirect_uri: `${window.location.origin}/auth/callback`,
    code_verifier: verifier,
  });

  const res = await fetch(`https://${domain}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  window.history.replaceState({}, '', '/');
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);

  if (!res.ok) {
    return { session: null, error: 'Authentication failed. Please try signing in again.' };
  }

  const tokens = (await res.json()) as { access_token: string; id_token?: string };
  let email = 'invited@ajama.io';
  if (tokens.id_token) {
    try {
      const payload = JSON.parse(atob(tokens.id_token.split('.')[1] ?? '')) as { email?: string };
      if (payload.email) email = payload.email;
    } catch {
      // Fallback email
    }
  }

  const session: AuthSession = {
    accessToken: tokens.access_token,
    email,
    isMock: false,
  };
  saveStoredSession(session);
  return { session, error: null };
}
