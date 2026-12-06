import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, Info, ShieldCheck, Video, XCircle } from 'lucide-react';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { Badge } from '@/components/ui/Badge.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { useAuthStore } from '@/stores/authStore.ts';

type Connection = {
  connected: boolean;
  source: 'managed' | 'environment' | null;
  canSave: boolean;
  updatedAt?: string | null;
};

type AuthMe = {
  roles?: string[];
};

const endpoint = '/integrations/youtube';

export function IntegrationsPage() {
  const userId = useAuthStore((state) => state.session?.user.id);
  const isAuthLoading = useAuthStore((state) => state.isLoading);
  const cache = useQueryClient();
  const connectionQuery = ['youtube-integration', userId];
  const statusQuery = ['youtube-connection-status', userId];

  const me = useQuery({
    queryKey: ['auth-me', userId],
    queryFn: ({ signal }) => apiRequest<AuthMe>('/auth/me', { signal }),
    enabled: Boolean(userId) && !isAuthLoading,
    staleTime: 60_000,
    retry: false,
  });

  const rolesResolved = me.isSuccess || me.isError;
  const isAdmin = Boolean(me.data?.roles?.includes('admin'));

  const adminConnection = useQuery({
    queryKey: connectionQuery,
    queryFn: ({ signal }) => apiRequest<Connection>(endpoint, { signal }),
    enabled: Boolean(userId) && !isAuthLoading && isAdmin,
    retry: false,
  });

  const studentStatus = useQuery({
    queryKey: statusQuery,
    queryFn: ({ signal }) => apiRequest<{ connected: boolean }>(`${endpoint}/status`, { signal }),
    enabled: Boolean(userId) && !isAuthLoading && rolesResolved && !isAdmin,
    retry: false,
  });

  const [replace, setReplace] = useState(false);
  const [visible, setVisible] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requestInProgress = useRef(false);

  async function update(method: 'PUT' | 'DELETE', key?: string) {
    if (requestInProgress.current) return;
    requestInProgress.current = true;
    setPending(true);
    setError('');
    setMessage('');
    try {
      const status = await apiRequest<Connection>(endpoint, {
        method,
        ...(key && { body: JSON.stringify({ key }) }),
      });
      if (useAuthStore.getState().session?.user.id !== userId) return;
      await cache.cancelQueries({ queryKey: connectionQuery });
      cache.setQueryData(connectionQuery, status);
      cache.setQueryData(statusQuery, { connected: status.connected });
      void cache.invalidateQueries({ queryKey: ['roadmap-videos'] });
      setReplace(false);
      setVisible(false);
      setConfirm(false);
      setMessage(status.connected ? 'YouTube Data API is connected.' : 'YouTube Data API disconnected.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update the connection.');
    } finally {
      requestInProgress.current = false;
      setPending(false);
    }
  }

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = new FormData(event.currentTarget).get('key');
    if (typeof key === 'string' && key.trim()) void update('PUT', key.trim());
  }

  const adminStatus = adminConnection.isSuccess ? adminConnection.data : undefined;
  const connected = isAdmin ? adminStatus?.connected : studentStatus.data?.connected;
  const checking = me.isPending || (isAdmin ? adminConnection.isPending : studentStatus.isPending);

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <Link className="text-sm font-medium text-primary hover:underline" to="/profile">
            Profile &amp; Settings
          </Link>
          <h1 className="mt-1">Integrations</h1>
          <p>
            See how Gyanix connects to YouTube for course imports, search, and recommendations.
          </p>
        </div>
      </header>

      <div className="grid w-full min-w-0 max-w-3xl gap-4">
        <Card className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="grid size-11 shrink-0 place-items-center rounded-control bg-primary/10 text-primary">
                <Video size={22} aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">YouTube</h2>
                  <Badge variant="secondary" className="text-2xs">
                    <ShieldCheck size={11} className="mr-1" />
                    Managed by Gyanix
                  </Badge>
                </div>
                <p className="text-xs text-text-secondary">
                  Shared YouTube Data API v3 integration for your workspace
                </p>
              </div>
            </div>

            {!checking && connected !== undefined && (
              <Badge variant={connected ? 'success' : 'warning'} className="gap-1">
                {connected ? (
                  <>
                    <CheckCircle2 size={12} aria-hidden="true" />
                    Connected
                  </>
                ) : (
                  <>
                    <XCircle size={12} aria-hidden="true" />
                    Unavailable
                  </>
                )}
              </Badge>
            )}
          </div>

          {checking && (
            <p role="status" className="text-sm text-text-secondary">
              Checking integration status…
            </p>
          )}

          {!isAdmin && studentStatus.isError && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-danger">
                YouTube connection status is unavailable right now.
              </p>
              <Button variant="secondary" size="sm" onClick={() => void studentStatus.refetch()}>
                Try again
              </Button>
            </div>
          )}

          {isAdmin && adminConnection.error && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-danger">
                {adminConnection.error instanceof ApiError &&
                adminConnection.error.code === 'DATABASE_SCHEMA_MISMATCH'
                  ? 'YouTube setup is unavailable. Check that Supabase migration 026 is applied.'
                  : adminConnection.error.message}
              </p>
              <Button variant="secondary" size="sm" onClick={() => void adminConnection.refetch()}>
                Try again
              </Button>
            </div>
          )}

          <div className="space-y-3 rounded-control border border-border bg-surface-subtle p-4 text-sm">
            <div className="flex items-start gap-2.5">
              <Info size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
              <div className="space-y-1.5">
                <p className="font-medium text-text-default">How YouTube works in Gyanix</p>
                <p className="text-xs leading-relaxed text-text-secondary">
                  Gyanix uses its shared YouTube Data API integration for{' '}
                  <strong>video discovery</strong>, <strong>playlist imports</strong>,{' '}
                  <strong>lecture metadata retrieval</strong>, and{' '}
                  <strong>AI roadmap lecture recommendations</strong>. Embedded lecture playback and
                  Study Rooms use YouTube&apos;s standard embedded player directly.
                </p>
              </div>
            </div>

            {connected === true && (
              <div className="border-t border-border/70 pt-2.5 text-xs text-text-secondary">
                <p className="font-medium text-success">
                  No additional action or personal API key is required from you.
                </p>
                <p className="mt-1">
                  Available features: YouTube video search, full playlist importing, automatic
                  lecture duration &amp; thumbnails, roadmap lecture recommendations, and Study Room
                  playback.
                </p>
              </div>
            )}

            {connected === false && (
              <div className="border-t border-border/70 pt-2.5 text-xs text-text-secondary">
                <p className="font-medium text-text-default">
                  {isAdmin
                    ? 'Connect an API key below to enable YouTube Data API features.'
                    : 'No action needed from you — an application administrator manages this key.'}
                </p>
                <p className="mt-1">
                  <strong>Still available:</strong> Watching existing lectures, timestamped notes,
                  and Study Rooms with direct YouTube links.
                  <br />
                  <strong>Requires integration:</strong> Importing playlists, searching YouTube
                  inside Gyanix, and roadmap video recommendations.
                </p>
              </div>
            )}
          </div>

          {isAdmin && adminStatus && (
            <div className="space-y-4 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
                <span>
                  Source:{' '}
                  <strong>
                    {adminStatus.source === 'environment'
                      ? 'Server environment variable'
                      : adminStatus.source === 'managed'
                        ? 'Encrypted database credential'
                        : 'Not configured'}
                  </strong>
                </span>
                {adminStatus.updatedAt && (
                  <span>
                    Last validated / updated:{' '}
                    <strong className="font-mono">
                      {new Date(adminStatus.updatedAt).toLocaleString()}
                    </strong>
                  </span>
                )}
              </div>

              {!adminStatus.canSave && (
                <p className="text-xs text-text-secondary">
                  Set <code>ENCRYPTION_KEY</code> on the API server to store or rotate keys from
                  this page.
                </p>
              )}

              {adminStatus.connected && !replace && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setError('');
                      setReplace(true);
                    }}
                    disabled={!adminStatus.canSave}
                  >
                    Replace key
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-danger"
                    onClick={() => {
                      setError('');
                      setConfirm(true);
                    }}
                  >
                    Disconnect
                  </Button>
                </div>
              )}

              {(!adminStatus.connected || replace) && adminStatus.canSave && (
                <form className="space-y-3" onSubmit={connect} autoComplete="off">
                  <label className="block text-xs font-medium" htmlFor="youtube-api-key">
                    YouTube Data API v3 key
                  </label>
                  <div className="flex min-w-0 items-center gap-2">
                    <Input
                      id="youtube-api-key"
                      name="key"
                      type={visible ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="off"
                      placeholder="Paste Google Cloud API key"
                      required
                      maxLength={128}
                      disabled={pending}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label={visible ? 'Hide API key' : 'Show API key'}
                      className="shrink-0"
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" isLoading={pending}>
                      {replace ? 'Validate and replace' : 'Validate and connect'}
                    </Button>
                    {replace && (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => {
                          setReplace(false);
                          setVisible(false);
                          setError('');
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                </form>
              )}

              {error && !confirm && (
                <p className="text-sm text-danger" role="alert">
                  {error}
                </p>
              )}
              {message && (
                <p role="status" className="text-sm text-success">
                  {message}
                </p>
              )}
            </div>
          )}
        </Card>

        {isAdmin && adminStatus?.canSave && (
          <Card className="space-y-3 p-5 sm:p-6">
            <h2 className="text-base font-semibold">Administrator setup guide</h2>
            <ol className="list-decimal space-y-2 pl-5 text-xs leading-relaxed text-text-secondary">
              <li>
                Open the{' '}
                <a
                  className="text-primary underline"
                  href="https://console.cloud.google.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Google Cloud console
                </a>
                .
              </li>
              <li>Select or create the authorized Gyanix Google Cloud project.</li>
              <li>
                In <strong>APIs &amp; Services → Library</strong>, enable{' '}
                <strong>YouTube Data API v3</strong>.
              </li>
              <li>
                In <strong>APIs &amp; Services → Credentials</strong>, choose{' '}
                <strong>Create credentials → API key</strong>.
              </li>
              <li>
                <a
                  className="text-primary underline"
                  href="https://cloud.google.com/api-keys/docs/add-restrictions-api-keys"
                  target="_blank"
                  rel="noreferrer"
                >
                  Restrict the key
                </a>{' '}
                to <strong>YouTube Data API v3</strong> (API restriction) and avoid HTTP referrer
                restrictions since the key is called server-side.
              </li>
              <li>
                {adminStatus.connected ? (
                  <>
                    Choose <strong>Replace key</strong>, paste the key, then choose{' '}
                    <strong>Validate and replace</strong>.
                  </>
                ) : (
                  <>
                    Paste the key into the card above and choose{' '}
                    <strong>Validate and connect</strong>.
                  </>
                )}
              </li>
            </ol>
            <p className="text-xs text-text-muted">
              Credentials are encrypted at rest with AES-256-GCM and never returned to client
              browsers.
            </p>
          </Card>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          title="Disconnect YouTube?"
          description="Playlist imports, video search, and roadmap lecture recommendations will be unavailable until a key is connected. Existing lectures can still be played when YouTube allows embedding."
          action="Disconnect"
          onClose={() => setConfirm(false)}
          onConfirm={() => void update('DELETE')}
          pending={pending}
          error={error}
        />
      )}
    </div>
  );
}
