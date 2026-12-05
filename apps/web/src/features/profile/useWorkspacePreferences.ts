import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';

export type WorkspacePreferences = { playgroundEnabled: boolean };
export function useWorkspacePreferences() {
  const id = useAuthStore((state) => state.session?.user.id);
  return useQuery({
    queryKey: ['workspace-preferences', id],
    queryFn: ({ signal }) =>
      apiRequest<WorkspacePreferences>('/users/workspace-preferences', { signal }),
    enabled: Boolean(id),
    staleTime: 60_000,
  });
}
