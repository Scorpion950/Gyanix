import { useAuthStore } from '@/stores/authStore.ts';

const apiRoot = (import.meta.env['VITE_API_URL'] || '/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().session?.access_token;
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${apiRoot}${path}`, { ...init, headers }).catch((error: unknown) => {
    if (init.signal?.aborted) throw error;
    throw new ApiError('Could not reach Gyanix. Check your connection and try again.', 0);
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) {
    throw new ApiError(
      typeof body?.error === 'string'
        ? body.error
        : body?.error?.message || 'Gyanix could not complete the request. Please try again.',
      response.status,
      typeof body?.error?.code === 'string' ? body.error.code : undefined,
    );
  }
  return body.data as T;
}
