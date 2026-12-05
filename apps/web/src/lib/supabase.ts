import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env['VITE_SUPABASE_URL'] as string;
const supabaseAnonKey = import.meta.env['VITE_SUPABASE_ANON_KEY'] as string;

// A missing local .env must never crash the public homepage. Auth pages show
// a useful setup/unavailable state instead of rendering a blank screen.
export const authConfigured = Boolean(
  supabaseUrl && supabaseAnonKey &&
  !supabaseUrl.includes('your-project') &&
  !supabaseAnonKey.includes('your-supabase')
);

export const supabase = createClient(
  authConfigured ? supabaseUrl : 'https://unconfigured-gyanix.invalid',
  authConfigured ? supabaseAnonKey : 'unconfigured-public-anon-key', {
  auth: {
    // Store session in localStorage for persistence between page loads
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    // Use PKCE flow for OAuth (more secure than implicit)
    flowType: 'pkce',
  },
});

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
