import { useAuthStore } from '@/stores/authStore.ts';
import { createBoundedTimeoutSignal, isAuthNetworkError, supabase } from './supabase.ts';

const apiRoot = (import.meta.env['VITE_API_URL'] || '/api').replace(/\/$/, '');

export function publicOrigin() {
  const configured = (import.meta.env['VITE_APP_URL'] as string | undefined)
    ?.trim()
    .replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    if (
      typeof window === 'undefined' ||
      !configured.includes('localhost') ||
      window.location.hostname === 'localhost'
    ) {
      return configured;
    }
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

let pendingRefresh: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (!pendingRefresh) {
    pendingRefresh = supabase.auth
      .refreshSession()
      .then(({ data, error }) => {
        if (error) {
          if (isAuthNetworkError(error) || (error.status && error.status >= 500)) {
            return null;
          }
          useAuthStore.getState().setSession(null);
          void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          return null;
        }
        if (!data.session?.access_token) {
          useAuthStore.getState().setSession(null);
          void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          return null;
        }
        useAuthStore.getState().setSession(data.session);
        return data.session.access_token;
      })
      .catch(() => null)
      .finally(() => {
        pendingRefresh = null;
      });
  }
  return pendingRefresh;
}

const API_TIMEOUT_MS = 20_000;

async function performFetch(path: string, init: RequestInit, token?: string) {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof Blob) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const bounded = createBoundedTimeoutSignal(API_TIMEOUT_MS, init.signal);
  try {
    const response = await fetch(`${apiRoot}${path}`, {
      ...init,
      headers,
      signal: bounded.signal,
    }).catch((error: unknown) => {
      if (init.signal?.aborted) throw error;
      if (bounded.timedOut()) {
        throw new ApiError('The request timed out. Please try again.', 504, 'REQUEST_TIMEOUT');
      }
      throw new ApiError('Could not reach Gyanix. Check your connection and try again.', 0);
    });
    const body = await response.json().catch(() => null);
    return { response, body };
  } finally {
    bounded.cleanup();
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().session?.access_token;
  let { response, body } = await performFetch(path, init, token);

  if (response.status === 401 && token && !init.signal?.aborted) {
    const refreshed = await refreshAccessToken();
    if (refreshed && refreshed !== token && !init.signal?.aborted) {
      ({ response, body } = await performFetch(path, init, refreshed));
    }
  }

  if (!response.ok || !body?.success) {
    // Vite proxy returns an empty 500 body when the API restarts (ECONNREFUSED).
    const status = body === null && response.status >= 500 ? 503 : response.status;
    throw new ApiError(
      typeof body?.error === 'string'
        ? body.error
        : body?.error?.message || 'Gyanix could not complete the request. Please try again.',
      status,
      typeof body?.error?.code === 'string' ? body.error.code : undefined,
    );
  }
  return body.data as T;
}
