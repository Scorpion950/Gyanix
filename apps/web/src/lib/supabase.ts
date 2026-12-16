import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env['VITE_SUPABASE_URL'] as string | undefined)?.trim();
const supabaseAnonKey = (import.meta.env['VITE_SUPABASE_ANON_KEY'] as string | undefined)?.trim();

function projectUrl() {
  try {
    const url = new URL(supabaseUrl ?? '');
    if (url.username || url.password || url.search || url.hash) return null;
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol === 'https:' || (local && url.protocol === 'http:')) {
      return url.href.replace(/\/+$/, '');
    }
  } catch {
    // A malformed environment value should not prevent the public site loading.
  }
  return null;
}

const authUrl = projectUrl();

// A missing local .env must never crash the public homepage. Auth pages show
// a useful setup/unavailable state instead of rendering a blank screen.
const project =
  authUrl &&
  supabaseAnonKey &&
  !authUrl.includes('your-project') &&
  !supabaseAnonKey.includes('your-supabase')
    ? { url: authUrl, publicKey: supabaseAnonKey }
    : null;

export const authConfigured = project !== null;
export const AUTH_REQUEST_TIMEOUT_MS = 10_000;
const RETRYABLE_AUTH_STATUSES = new Set([502, 503, 504, 526]);

export function createBoundedTimeoutSignal(
  timeoutMs: number,
  external?: AbortSignal | null,
): { signal: AbortSignal; cleanup: () => void; timedOut: () => boolean } {
  const controller = new AbortController();
  let didTimeout = false;
  const onAbort = () => controller.abort(external?.reason);
  if (external) {
    if (external.aborted) {
      controller.abort(external.reason);
    } else {
      external.addEventListener('abort', onAbort, { once: true });
    }
  }
  const timer = globalThis.setTimeout(() => {
    didTimeout = true;
    controller.abort(new DOMException('Auth request timed out', 'TimeoutError'));
  }, timeoutMs);

  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    },
  };
}

export async function boundedAuthFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const method = (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const isIdempotentRead = method === 'GET' || method === 'HEAD';
  const maxAttempts = isIdempotentRead ? 2 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (init.signal?.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }
    const bounded = createBoundedTimeoutSignal(AUTH_REQUEST_TIMEOUT_MS, init.signal);
    try {
      const response = await fetch(input, { ...init, signal: bounded.signal });
      if (
        attempt < maxAttempts - 1 &&
        RETRYABLE_AUTH_STATUSES.has(response.status) &&
        !init.signal?.aborted
      ) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 350));
        continue;
      }
      return response;
    } catch (error) {
      if (attempt < maxAttempts - 1 && !init.signal?.aborted) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 350));
        continue;
      }
      throw error;
    } finally {
      bounded.cleanup();
    }
  }
  throw new Error('Authentication request failed');
}

// Capture URL parameters before Supabase processes the return.
const initialUrl = typeof window === 'undefined' ? null : new URL(window.location.href);
const initialHash = new URLSearchParams(initialUrl?.hash.slice(1));
const isAuthReturn = ['code', 'error', 'error_code', 'access_token'].some(
  (key) => initialUrl?.searchParams.has(key) || initialHash.has(key),
);
export const authReturnPath = isAuthReturn ? initialUrl?.pathname : undefined;

export const supabase = createClient(
  project?.url ?? 'https://unconfigured-gyanix.invalid',
  project?.publicKey ?? 'unconfigured-public-anon-key',
  {
    global: {
      fetch: boundedAuthFetch,
    },
    auth: {
      // Store session in localStorage for persistence between page loads
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      // Use PKCE flow for OAuth (more secure than implicit)
      flowType: 'pkce',
    },
  },
);

export const authCallbackPath = '/auth/callback';
const authReturnTargetKey = 'gyanix:auth-return-to';

export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null;
  }
  if (['/login', '/register', '/auth/callback', '/forgot-password', '/reset-password'].includes(trimmed.split('?')[0] ?? '')) {
    return null;
  }
  return trimmed;
}

export function saveAuthReturnTarget(path: string | null | undefined) {
  const safe = safeReturnPath(path);
  try {
    if (safe) sessionStorage.setItem(authReturnTargetKey, safe);
    else sessionStorage.removeItem(authReturnTargetKey);
  } catch {
    // Ignore storage unavailability in restricted browsing modes.
  }
}

export function consumeAuthReturnTarget(): string | null {
  try {
    const value = sessionStorage.getItem(authReturnTargetKey);
    sessionStorage.removeItem(authReturnTargetKey);
    return safeReturnPath(value);
  } catch {
    return null;
  }
}

export function authCallbackUrl() {
  return new URL(authCallbackPath, window.location.origin).href;
}

export type SocialProvider = 'google' | 'github';

export const authConnectionMessage = import.meta.env.DEV
  ? 'Cannot reach Supabase Auth. Check that VITE_SUPABASE_URL points to an active project and that its hostname resolves.'
  : 'Cannot reach the sign-in service. Please try again shortly.';

export async function startSocialSignIn(provider: SocialProvider, returnTo?: string | null) {
  if (!project) {
    return import.meta.env.DEV
      ? 'Add the Supabase project URL and public key to apps/web/.env, then restart the frontend.'
      : 'Sign-in is temporarily unavailable.';
  }

  saveAuthReturnTarget(returnTo);
  const name = provider === 'google' ? 'Google' : 'GitHub';
  try {
    // signInWithOAuth builds a URL without contacting Supabase. Check the host
    // first so DNS and provider failures can be shown inside the form.
    const response = await boundedAuthFetch(`${project.url}/auth/v1/settings`, {
      headers: { apikey: project.publicKey },
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return import.meta.env.DEV
          ? 'Supabase rejected the public key. Check that it belongs to the configured project.'
          : 'Sign-in is temporarily unavailable.';
      }
      return authConnectionMessage;
    }

    const settings = (await response.json()) as {
      external?: Partial<Record<SocialProvider, boolean>>;
    };
    if (settings.external?.[provider] === false) {
      return `${name} sign-in is disabled for this project. Use email or try another provider.`;
    }

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: authCallbackUrl(), skipBrowserRedirect: true },
    });
    if (error || !data.url) return `Could not start ${name} sign-in. Please try again.`;
    window.location.assign(data.url);
    return null;
  } catch {
    return authConnectionMessage;
  }
}

const authReturnKeys = [
  'code',
  'sb_flow_id',
  'error',
  'error_code',
  'error_description',
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
  'token_type',
  'expires_in',
  'expires_at',
  'type',
];
let authReturnResult: Promise<string | null> | undefined;

export function getAuthReturnError() {
  if (!authReturnPath) return Promise.resolve(null);
  return (authReturnResult ??= resolveAuthReturnError().catch((err) => {
    authReturnResult = undefined;
    throw err;
  }));
}

async function resolveAuthReturnError() {
  if (!authReturnPath) return null;

  let error: {
    name?: string | undefined;
    message?: string | undefined;
    status?: number | undefined;
  } | null = null;
  try {
    const init = await supabase.auth.initialize();
    error = init.error;
  } catch (err) {
    error =
      err instanceof Error
        ? { name: err.name, message: err.message, status: 0 }
        : { name: 'AuthRetryableFetchError', status: 0 };
  }
  const url = new URL(window.location.href);
  const failure = initialUrl?.searchParams.get('error') ?? initialHash.get('error');
  const errorCode = initialUrl?.searchParams.get('error_code') ?? initialHash.get('error_code');
  const missingVerifier = url.searchParams.has('code');

  if (url.pathname === authReturnPath) {
    for (const key of authReturnKeys) url.searchParams.delete(key);
    if (['error', 'error_code', 'access_token'].some((key) => initialHash.has(key))) url.hash = '';
    if (url.href !== window.location.href)
      window.history.replaceState(window.history.state, '', url);
  }

  if (error && isAuthNetworkError(error)) return authConnectionMessage;
  if (errorCode === 'otp_expired') return 'This link has expired. Please request a new one.';
  if (failure === 'access_denied') return 'Sign-in was canceled or denied by the provider.';
  if (error || failure || errorCode || missingVerifier) {
    return 'This link could not be verified. Start again in the same browser you used to request it.';
  }
  return null;
}

/** Detects DNS, offline, or unreachable Supabase host errors returned by supabase-js. */
export function isAuthNetworkError(error: {
  name?: string | undefined;
  message?: string | undefined;
  status?: number | undefined;
}): boolean {
  const message = (error.message ?? '').toLowerCase();
  return (
    error.name === 'AuthRetryableFetchError' ||
    error.status === 0 ||
    message.includes('failed to fetch') ||
    message.includes('networkerror') ||
    message.includes('load failed') ||
    message.includes('enotfound')
  );
}
