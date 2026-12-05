import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

// Polyfill or fallback WebSocket for test environments or older runtime runners
if (typeof (globalThis as unknown as { WebSocket?: unknown }).WebSocket === 'undefined') {
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = class DummyWebSocket {};
}

/**
 * Custom bounded fetch with immediate failure on network disconnects.
 * Prevents PostgREST from hanging in exponential-backoff retry loops when remote Supabase
 * instances are sleeping, unreachable, unmigrated, or in test environments.
 */
const boundedFetch: typeof fetch = async (url, options = {}) => {
  if (env.NODE_ENV === 'test') {
    return Response.json({ code: 'OFFLINE_TEST', message: 'Offline test' }, { status: 503 });
  }
  const timeout = AbortSignal.timeout(6500);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    return await fetch(url, { ...options, signal });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return timeout.aborted
      ? Response.json({ code: 'TRANSPORT_TIMEOUT', message: 'Database timeout' }, { status: 504 })
      : Response.json(
          { code: 'TRANSPORT_NETWORK', message: 'Database network failure' },
          { status: 503 },
        );
  }
};

/**
 * Supabase admin client — uses the service-role key.
 * NEVER send this client or its key to the frontend.
 * Use only for server-side admin/system operations that must bypass RLS.
 */
export const supabaseAdmin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  db: { retry: false },
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
  global: {
    fetch: boundedFetch,
  },
});

export const supabaseAuth = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: {
    fetch: (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(8000) }),
  },
});

/**
 * Create a user-scoped Supabase client using the user's JWT.
 * This client respects Row Level Security policies.
 */
export function createUserClient(accessToken: string) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    db: { retry: false },
    accessToken: async () => accessToken,
    global: { fetch: boundedFetch },
  });
}
