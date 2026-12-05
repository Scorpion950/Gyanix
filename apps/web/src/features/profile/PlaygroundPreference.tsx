import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { useWorkspacePreferences, type WorkspacePreferences } from './useWorkspacePreferences.ts';

export function PlaygroundPreference() {
  const id = useAuthStore((state) => state.session?.user.id);
  const cache = useQueryClient();
  const preferences = useWorkspacePreferences();
  const update = useMutation({
    mutationFn: (playgroundEnabled: boolean) =>
      apiRequest<WorkspacePreferences>('/users/workspace-preferences', {
        method: 'PUT',
        body: JSON.stringify({ playgroundEnabled }),
      }),
    onSuccess: (data) => cache.setQueryData(['workspace-preferences', id], data),
  });

  return (
    <div className="rounded-card border border-border bg-surface p-4">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-4 accent-primary"
          checked={preferences.data?.playgroundEnabled ?? false}
          disabled={!preferences.isSuccess || update.isPending}
          onChange={(e) => update.mutate(e.target.checked)}
        />
        <span>
          <strong className="block">Enable Code Playground</strong>
          <span className="text-sm text-text-muted">
            Show the playground in your Development navigation.
          </span>
        </span>
      </label>
      {(preferences.error || update.error) && (
        <p role="alert" className="mt-2 text-danger">
          Could not load or save the playground preference.
        </p>
      )}
    </div>
  );
}
