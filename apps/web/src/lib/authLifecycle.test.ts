import { afterEach, describe, expect, it, vi } from 'vitest';
import { boundedAuthFetch, isAuthNetworkError } from './supabase.ts';

describe('authentication resilience utilities', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retries idempotent GET requests once on transient gateway errors such as 526', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('TLS error', { status: 526 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ external: { google: true } }), { status: 200 }),
      );

    const response = await boundedAuthFetch('https://example.supabase.co/auth/v1/settings', {
      method: 'GET',
    });

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('does not retry non-idempotent POST auth mutations on 5xx responses', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Gateway error', { status: 503 }));

    const response = await boundedAuthFetch('https://example.supabase.co/auth/v1/token', {
      method: 'POST',
    });

    expect(response.status).toBe(503);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('recognizes transient network and fetch failures', () => {
    expect(isAuthNetworkError({ name: 'AuthRetryableFetchError' })).toBe(true);
    expect(isAuthNetworkError({ status: 0 })).toBe(true);
    expect(isAuthNetworkError({ message: 'Failed to fetch' })).toBe(true);
    expect(isAuthNetworkError({ status: 400, message: 'Invalid login credentials' })).toBe(false);
  });
});
