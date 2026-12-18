import { getRuntimeConfig } from './runtimeConfig.js';

export interface AuthSession {
  accessToken: string;
  email: string;
  isMock: boolean;
}

const SESSION_KEY = 'wsit_auth_session_v1';
const PKCE_VERIFIER_KEY = 'wsit_pkce_verifier';

export function isMockModeEnabled(): boolean {
  return getRuntimeConfig().useMockData;
}

export function isGoogleIdpEnabled(): boolean {
  return getRuntimeConfig().googleIdpEnabled;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const segment = token.split('.')[1] ?? '';
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return JSON.parse(atob(padded)) as Record<string, unknown>;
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

export interface CognitoLoginOptions {
  provider?: 'Google';
  flow?: 'login' | 'signup';
}

/**
 * Initiates Cognito Hosted UI OAuth2 Authorization Code + PKCE flow
 * (optionally jumping directly into Google Sign-In or invited first-time password creation).
 */
export async function startCognitoLogin(options: CognitoLoginOptions = {}): Promise<void> {
  const { cognitoDomain: domain, cognitoClientId: clientId } = getRuntimeConfig();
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
  if (options.provider) {
    params.set('identity_provider', options.provider);
  }

  const endpoint = options.flow === 'signup' && !options.provider ? 'signup' : 'oauth2/authorize';
  window.location.assign(`https://${domain}/${endpoint}?${params.toString()}`);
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
  const { cognitoDomain: domain, cognitoClientId: clientId } = getRuntimeConfig();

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
      const payload = decodeJwtPayload(tokens.id_token);
      if (typeof payload.email === 'string' && payload.email) {
        email = payload.email;
      }
    } catch {
      // Fallback email
    }
  }

  // Send Cognito id_token when available so API Gateway's JWT authorizer forwards
  // both `sub` and `email` claims (enabling immediate DynamoDB user-disable checks).
  const session: AuthSession = {
    accessToken: tokens.id_token ?? tokens.access_token,
    email,
    isMock: false,
  };
  saveStoredSession(session);
  return { session, error: null };
}
