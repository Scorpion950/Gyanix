import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { SocialSignIn } from './SocialSignIn.tsx';
import { LoginSchema, type LoginInput } from '@gyanix/shared';
import { supabase, authConfigured, isAuthNetworkError, safeReturnPath } from '@/lib/supabase.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { cn } from '@/lib/utils.ts';

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = safeReturnPath(searchParams.get('next'));
  const setSession = useAuthStore((state) => state.setSession);
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(LoginSchema),
    mode: 'onBlur',
  });

  async function handleEmailLogin(data: LoginInput) {
    setLoginError('');
    if (!authConfigured) {
      setLoginError(import.meta.env.DEV ? 'Authentication is not configured yet. Add your Supabase URL and public anon key to apps/web/.env, then restart the frontend.' : 'Sign in is temporarily unavailable. Please contact the site owner.');
      return;
    }
    try {
      const { data: result, error } = await supabase.auth.signInWithPassword({
        email: data.email.trim(),
        password: data.password,
      });

      if (error) {
        const message = error.message.toLowerCase();
        let notice = 'Sign in is unavailable right now. Please try again later.';
        if (isAuthNetworkError(error)) {
          notice = import.meta.env.DEV
            ? 'Cannot reach the Supabase project in apps/web/.env. Verify VITE_SUPABASE_URL points to a live Supabase project and check your connection.'
            : 'Cannot connect to the sign-in service. Check your internet connection and try again.';
        } else if (message.includes('invalid login credentials')) notice = 'Incorrect email or password. Please check your details.';
        else if (message.includes('email not confirmed')) notice = 'Please verify your email address. Check your inbox for the confirmation link.';
        else if (error.status === 429 || message.includes('rate limit')) notice = 'Too many sign-in attempts. Please wait a few minutes.';
        setLoginError(notice);
        return;
      }

      if (result.session) {
        setSession(result.session);
      } else {
        setLoginError('Sign-in did not return a session. Please try again.');
        return;
      }
      navigate(nextPath ?? '/dashboard', { replace: true });
    } catch {
      setLoginError('Cannot connect to the sign-in service. Check your internet connection and try again.');
    }
  }


  return (
    <div className="auth-content">
      <div className="mb-8">
        <h1 className="text-2xl font-heading font-bold text-text-default mb-2">
          Welcome back.
        </h1>
        <p className="auth-intro">
          Sign in to continue your courses, practice sessions, and learning plans.
        </p>
      </div>

      {!authConfigured && <p className="auth-error mb-5" role="status">{import.meta.env.DEV ? 'Supabase is not configured for this local copy. Add your public settings to apps/web/.env before signing in.' : 'Sign in is currently unavailable. Please contact the site owner.'}</p>}

      <SocialSignIn disabled={isSubmitting} returnTo={nextPath} />

      {/* Email form */}
      <form onSubmit={handleSubmit(handleEmailLogin)} noValidate className="space-y-4">
        <FormField label="Email address" error={errors.email?.message}>
          <input
            id="email-address"
            {...register('email')}
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            className={inputClass(!!errors.email)}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? 'email-error' : undefined}
          />
          {errors.email && (
            <p id="email-error" className="mt-1 text-xs text-danger" role="alert">
              {errors.email.message}
            </p>
          )}
        </FormField>

        <FormField label="Password" error={errors.password?.message}>
          <div className="relative">
            <input
              id="password"
              {...register('password')}
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Your password"
              className={cn(inputClass(!!errors.password), 'pr-10')}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? 'password-error' : undefined}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-control text-text-muted hover:text-text-default transition-colors"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {errors.password && (
            <p id="password-error" className="mt-1 text-xs text-danger" role="alert">
              {errors.password.message}
            </p>
          )}
        </FormField>

        <div className="flex justify-end">
          <Link
            to="/forgot-password"
            className="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            Forgot password?
          </Link>
        </div>

        {loginError && <p className="auth-error" role="alert">{loginError}</p>}

        <button
          type="submit"
          disabled={isSubmitting}
          className={cn(
            'auth-submit w-full min-h-11 rounded-control font-medium text-sm',
            'bg-primary text-primary-foreground',
            'hover:bg-primary/90 active:bg-primary/80',
            'transition-colors duration-micro',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            'flex items-center justify-center gap-2',
          )}
        >
          {isSubmitting ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              Signing in…
            </>
          ) : (
            'Sign in'
          )}
        </button>
      </form>

      <p className="auth-switch mt-6 text-center text-xs text-text-muted">
        Don't have an account?{' '}
        <Link
          to={nextPath ? `/register?next=${encodeURIComponent(nextPath)}` : '/register'}
          className="text-primary hover:underline font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        >
          Create one — it's free
        </Link>
      </p>
    </div>
  );
}

// ─── Shared sub-components ───────────────────────────────────────────────────

function inputClass(hasError: boolean) {
  return cn(
    'auth-field-input w-full h-12 px-3 rounded-control text-sm bg-background border',
    'text-text-default placeholder:text-text-muted',
    'transition-colors duration-micro focus:outline-none',
    'focus:ring-2 focus:ring-primary focus:ring-offset-0',
    hasError
      ? 'border-danger focus:ring-danger'
      : 'border-border focus:border-primary',
  );
}

function FormField({
  label,
  error: _error,
  children,
}: {
  label: string;
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={label.toLowerCase().replace(/\s+/g, '-')} className="auth-field-label block text-xs font-medium text-text-secondary mb-1.5">
        {label}
      </label>
      {children}
    </div>
  );
}
