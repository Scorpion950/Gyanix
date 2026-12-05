import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { supabase, authConfigured, isAuthNetworkError } from '@/lib/supabase.ts';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!authConfigured) {
      setError(import.meta.env.DEV ? 'Authentication is not configured yet. Add your Supabase URL and public anon key to apps/web/.env.' : 'Password reset is temporarily unavailable.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetError) {
        if (isAuthNetworkError(resetError)) {
          setError(import.meta.env.DEV ? 'Cannot reach the Supabase project in apps/web/.env. Verify VITE_SUPABASE_URL.' : 'Connection problem. Please try again.');
        } else {
          setError(resetError.status === 429 ? 'Too many requests. Please wait before trying again.' : 'We could not send the email. Check your connection and try again.');
        }
        return;
      }
      // The confirmation does not disclose whether an email is registered.
      setSent(true);
    } catch {
      setError('Connection problem. Please try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="auth-content">
      <Link to="/login" className="mb-7 inline-flex min-h-11 items-center gap-2 text-xs font-medium text-text-secondary hover:text-primary"><ArrowLeft size={16}/> Back to sign in</Link>
      {sent ? <div role="status" className="space-y-4"><CheckCircle2 size={35} className="text-success"/><h1 className="text-2xl font-bold">Check your inbox</h1><p className="text-sm leading-relaxed text-text-secondary">If an account exists for that email address, you'll receive a password reset link shortly. Check your spam folder too.</p></div> : <>
        <Mail size={34} className="mb-4 text-primary"/>
        <h1 className="mb-2 text-2xl font-bold">Forgot your password?</h1>
        <p className="mb-7 text-sm leading-relaxed text-text-secondary">Enter your account email. We'll send you a secure link to choose a new password.</p>
        <form onSubmit={submit} className="space-y-4">
          <div><label htmlFor="recovery-email" className="auth-field-label mb-2 block text-xs font-semibold text-text-secondary">Email address</label><input id="recovery-email" autoComplete="email" type="email" required value={email} onChange={(e)=>setEmail(e.target.value)} placeholder="you@example.com" className="auth-field-input h-12 w-full rounded-control border border-border bg-background px-3 text-sm text-text-default"/></div>
          {error && <p role="alert" className="auth-error text-xs text-danger">{error}</p>}
          <button disabled={sending} type="submit" className="auth-submit flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{sending && <Loader2 size={16} className="animate-spin"/>}Send reset link</button>
        </form>
      </>}
    </div>
  );
}
