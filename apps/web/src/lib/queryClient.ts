import { QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError } from './api.ts';

function isTransient(error: unknown) {
  return error instanceof ApiError && [0, 502, 503, 504].includes(error.status);
}

export function pollWithBackoff(interval: number) {
  return (query: { state: { errorUpdateCount: number; error: Error | null } }) => {
    const { error, errorUpdateCount } = query.state;
    if (error && !isTransient(error)) return false as const;
    return error ? Math.min(interval * 2 ** errorUpdateCount, 5 * 60_000) : interval;
  };
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 10, // 10 minutes
      retry: (failureCount, error) => failureCount < 1 && isTransient(error),
      retryDelay: (attempt) => Math.min(1500 * 2 ** attempt, 15_000),
      refetchOnWindowFocus: false,
    },
    mutations: {
      onError: (error) => {
        const message =
          error instanceof Error ? error.message : 'Something went wrong. Please try again.';
        toast.error(message);
      },
    },
  },
});
