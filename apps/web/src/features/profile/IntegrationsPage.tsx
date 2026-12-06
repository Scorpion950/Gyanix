import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, Video } from 'lucide-react';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';

type Connection = {
  connected: boolean;
  source: 'managed' | 'environment' | null;
  canSave: boolean;
};
const endpoint = '/integrations/youtube';
const connectionQuery = ['youtube-integration'];

export function IntegrationsPage() {
  const cache = useQueryClient();
  const connection = useQuery({
    queryKey: connectionQuery,
    queryFn: ({ signal }) => apiRequest<Connection>(endpoint, { signal }),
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
      await cache.cancelQueries({ queryKey: connectionQuery });
      cache.setQueryData(connectionQuery, status);
      void cache.invalidateQueries({ queryKey: ['roadmap-videos'] });
      setReplace(false);
      setVisible(false);
      setConfirm(false);
      setMessage(status.connected ? 'YouTube is connected.' : 'YouTube Data API disconnected.');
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

  const status = connection.data;
  const unauthorized = connection.error instanceof ApiError && connection.error.status === 403;

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <Link className="text-sm font-medium text-primary hover:underline" to="/profile">
            Settings
          </Link>
          <h1>Integrations</h1>
          <p>
            Manage the YouTube Data API connection used for playlist imports and lecture
            recommendations.
          </p>
        </div>
      </header>
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
        <Card className="space-y-4 p-4 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Video size={22} className="text-primary" /> YouTube
          </h2>
          {connection.isPending && (
            <p role="status" className="text-text-secondary">
              Checking connection…
            </p>
          )}
          {unauthorized && (
            <p className="text-text-secondary">
              An application administrator manages the shared YouTube connection.
            </p>
          )}
          {connection.error && !unauthorized && (
            <div className="space-y-2">
              <p role="alert" className="text-danger">
                {connection.error.message}
              </p>
              <Button variant="secondary" size="sm" onClick={() => void connection.refetch()}>
                Try again
              </Button>
            </div>
          )}
          {status && (
            <>
              <p
                className={
                  status.connected ? 'font-medium text-success' : 'font-medium text-text-secondary'
                }
              >
                {status.connected
                  ? status.source === 'environment'
                    ? 'Connected via server environment'
                    : 'Connected'
                  : 'Disconnected'}
              </p>
              {!status.canSave && (
                <p className="text-text-secondary">
                  Set the API server’s encryption secret to enable key updates.
                </p>
              )}
              {status.connected && !replace && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setError('');
                      setReplace(true);
                    }}
                    disabled={!status.canSave}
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
              {(!status.connected || replace) && status.canSave && (
                <form className="space-y-3" onSubmit={connect} autoComplete="off">
                  <label className="block font-medium" htmlFor="youtube-api-key">
                    YouTube API key
                  </label>
                  <div className="flex min-w-0 items-center gap-2">
                    <Input
                      id="youtube-api-key"
                      name="key"
                      type={visible ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="off"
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
                <p className="text-danger" role="alert">
                  {error}
                </p>
              )}
              {message && (
                <p role="status" className="text-text-secondary">
                  {message}
                </p>
              )}
            </>
          )}
        </Card>
        <Card className="space-y-3 p-4 sm:p-6">
          <h2 className="text-lg font-semibold">How to get a YouTube API key</h2>
          <ol className="list-decimal space-y-2 pl-5 text-text-secondary">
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
              Open <strong>APIs &amp; Services → Library</strong>.
            </li>
            <li>
              Enable <strong>YouTube Data API v3</strong>.
            </li>
            <li>
              Open <strong>APIs &amp; Services → Credentials</strong>.
            </li>
            <li>
              Choose <strong>Create credentials → API key</strong>.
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
              to YouTube Data API v3.
            </li>
            <li>
              Copy the key and choose <strong>Validate and connect</strong> in Gyanix.
            </li>
          </ol>
          <p className="text-text-secondary">
            YouTube API quota is shared across the project. Check usage and limits in the Cloud
            console, and review your Google Cloud billing settings for any charges associated with
            your services.{' '}
            <a
              className="text-primary underline"
              href="https://developers.google.com/youtube/data/getting-started#quota"
              target="_blank"
              rel="noreferrer"
            >
              YouTube quota documentation
            </a>
          </p>
        </Card>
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
