import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { authConnectionMessage, isAuthNetworkError, supabase } from '@/lib/supabase.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { LoadingScreen } from '@/components/ui/LoadingScreen.tsx';

export function ResetPasswordPage({ linkError }: { linkError: string | null }) {
  const navigate = useNavigate();
  const { session, recoveryUserId, isLoading } = useAuthStore();
  const canReset = Boolean(session && session.user.id === recoveryUserId && !linkError);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!canReset) return;
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError('Use at least 8 characters, one uppercase letter, and one number.');
      return;
    }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(isAuthNetworkError(updateError) ? authConnectionMessage :
          updateError.code === 'same_password' ? 'Choose a password different from your current password.' :
          updateError.code === 'weak_password' ? 'Choose a longer, unique password.' :
          'Could not update your password. Try again or request a new reset link.');
        return;
      }
      await supabase.auth.signOut({ scope: 'local' });
      navigate('/login', { replace: true });
    } catch {
      setError('Connection problem. Please try again.');
    } finally { setSaving(false); }
  }

  if (isLoading) return <LoadingScreen />;
  if (!canReset) return (
    <div className="auth-content">
      <h1>Reset your password</h1>
      <p className="auth-error mt-4" role="alert">{linkError ?? 'Open a valid reset link from your email to continue.'}</p>
      <Link to="/forgot-password" className="auth-submit mt-5 inline-flex items-center justify-center">Request a new link</Link>
    </div>
  );

  return <div className="auth-content"><h1 className="mb-2">Set a new password</h1><p className="auth-intro mb-6">Use at least 8 characters, one uppercase letter, and one number.</p>
    <form onSubmit={submit} className="space-y-4">
      <div><label htmlFor="reset-password" className="auth-field-label mb-2 block text-xs font-semibold">New password</label><input id="reset-password" type="password" autoComplete="new-password" required value={password} onChange={(e)=>setPassword(e.target.value)} className="auth-field-input h-12 w-full rounded-control border border-border bg-background px-3 text-sm"/></div>
      <div><label htmlFor="confirm-password" className="auth-field-label mb-2 block text-xs font-semibold">Confirm new password</label><input id="confirm-password" type="password" autoComplete="new-password" required value={confirm} onChange={(e)=>setConfirm(e.target.value)} className="auth-field-input h-12 w-full rounded-control border border-border bg-background px-3 text-sm"/></div>
      {error && <p role="alert" className="auth-error text-xs text-danger">{error} <Link className="underline" to="/forgot-password">Get a reset link</Link></p>}
      <button disabled={saving} type="submit" className="auth-submit flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving && <Loader2 size={16} className="animate-spin"/>}Update password</button>
    </form>
  </div>;
}
