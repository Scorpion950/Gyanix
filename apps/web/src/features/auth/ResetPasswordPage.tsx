import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase.ts';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError('Use at least 8 characters, one uppercase letter, and one number.');
      return;
    }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setError('This reset link is invalid or expired. Request a new link.'); return; }
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) { setError('Could not update your password. Please request a new reset link.'); return; }
      await supabase.auth.signOut();
      navigate('/login', { replace: true });
    } catch {
      setError('Connection problem. Please try again.');
    } finally { setSaving(false); }
  }

  return <div className="auth-content"><KeyRound className="mb-4 text-primary" size={34}/><h1 className="mb-2 text-2xl font-bold">Set a new password</h1><p className="mb-6 text-sm text-text-secondary">Choose a password you haven't used before.</p>
    <form onSubmit={submit} className="space-y-4">
      <div><label htmlFor="reset-password" className="auth-field-label mb-2 block text-xs font-semibold">New password</label><input id="reset-password" type="password" autoComplete="new-password" required value={password} onChange={(e)=>setPassword(e.target.value)} className="auth-field-input h-12 w-full rounded-control border border-border bg-background px-3 text-sm"/></div>
      <div><label htmlFor="confirm-password" className="auth-field-label mb-2 block text-xs font-semibold">Confirm new password</label><input id="confirm-password" type="password" autoComplete="new-password" required value={confirm} onChange={(e)=>setConfirm(e.target.value)} className="auth-field-input h-12 w-full rounded-control border border-border bg-background px-3 text-sm"/></div>
      {error && <p role="alert" className="auth-error text-xs text-danger">{error} <Link className="underline" to="/forgot-password">Get a reset link</Link></p>}
      <button disabled={saving} type="submit" className="auth-submit flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving && <Loader2 size={16} className="animate-spin"/>}Update password</button>
    </form>
  </div>;
}
