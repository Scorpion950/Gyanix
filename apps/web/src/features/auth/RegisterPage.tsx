import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2, Check, X } from 'lucide-react';
import { SocialSignIn } from './SocialSignIn.tsx';
import { RegisterSchema, type RegisterInput } from '@gyanix/shared';
import {
  supabase,
  authConfigured,
  createBoundedTimeoutSignal,
  isAuthNetworkError,
  authCallbackUrl,
  safeReturnPath,
  saveAuthReturnTarget,
} from '@/lib/supabase.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { cn } from '@/lib/utils.ts';
import { useQuery } from '@tanstack/react-query';

export function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = safeReturnPath(searchParams.get('next'));
  const setSession = useAuthStore((state) => state.setSession);
  const [showPassword, setShowPassword] = useState(false);
  const [usernameInput, setUsernameInput] = useState('');
  const [signupNotice, setSignupNotice] = useState('');
  const [signupError, setSignupError] = useState('');

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(RegisterSchema),
    mode: 'onBlur',
  });

  const password = watch('password', '');
  const username = watch('username', '');

  // Wait for typing to pause before hitting the username availability endpoint.
  useEffect(() => {
    const timer = setTimeout(() => setUsernameInput(username), 350);
    return () => clearTimeout(timer);
  }, [username]);

  // Debounced username availability check
  const { data: usernameCheck, isFetching: checkingUsername } = useQuery({
    queryKey: ['username-check', usernameInput],
    queryFn: async ({ signal }) => {
      if (!usernameInput || usernameInput.length < 3) return null;
      const apiUrl = (import.meta.env['VITE_API_URL'] as string) || '/api';
      const bounded = createBoundedTimeoutSignal(6000, signal);
      try {
        const res = await fetch(`${apiUrl}/users/check-username/${encodeURIComponent(usernameInput)}`, {
          signal: bounded.signal,
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { success: boolean; data?: { available: boolean } };
        return json.success ? json.data?.available ?? null : null;
      } catch {
        return null;
      } finally {
        bounded.cleanup();
      }
    },
    enabled: usernameInput.length >= 3 && /^[a-zA-Z0-9_-]+$/.test(usernameInput),
    staleTime: 10_000,
    retry: false,
  });

  const passwordStrength = getPasswordStrength(password);

  async function handleEmailRegister(data: RegisterInput) {
    setSignupError('');
    setSignupNotice('');
    if (!authConfigured) {
      setSignupError(import.meta.env.DEV ? 'Authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in apps/web/.env, then restart the frontend.' : 'Account creation is temporarily unavailable. Please contact the site owner.');
      return;
    }
    try {
      const cleanEmail = data.email.trim();
      const cleanDisplayName = data.displayName.trim();
      const cleanUsername = data.username.trim();
      const { data: result, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: data.password,
        options: {
          data: {
            full_name: cleanDisplayName,
            display_name: cleanDisplayName,
            preferred_username: cleanUsername,
            username: cleanUsername,
          },
          emailRedirectTo: authCallbackUrl(),
        },
      });

      if (error) {
        let message = 'Account creation is temporarily unavailable. Please try later.';
        const reason = error.message.toLowerCase();
        if (isAuthNetworkError(error)) {
          message = import.meta.env.DEV
            ? 'Cannot reach the Supabase project in apps/web/.env. Verify VITE_SUPABASE_URL points to a live Supabase project and check your connection.'
            : 'Could not connect to authentication. Please check your connection and try again.';
        } else if (reason.includes('already registered') || reason.includes('already exists')) message = 'An account with this email already exists. Try signing in.';
        else if (error.status === 429 || reason.includes('rate limit')) message = 'Too many attempts. Please wait a few minutes before trying again.';
        else if (reason.includes('invalid') && reason.includes('email')) message = 'This email address was rejected. Please check it and try again.';
        else if (reason.includes('password')) message = 'Password rejected. Try a longer, unique password with an uppercase letter and a number.';
        else if (reason.includes('signups not allowed') || reason.includes('signup is disabled')) message = 'Email sign-up is currently disabled for this project. Please contact the site owner.';
        else if (reason.includes('database error') || reason.includes('saving new user')) message = 'Supabase could not save your account. The site owner needs to check Auth logs and database signup triggers.';
        else if (error.status && error.status >= 500) message = import.meta.env.DEV ? `Supabase sign-up failed (${error.status}). Check Auth logs, SMTP settings, and profile triggers.` : 'The account service is temporarily unavailable. Please try later.';
        setSignupError(message);
        return;
      }

      if (result.session) {
        setSession(result.session);
        toast.success('Welcome to Gyanix!');
        navigate(nextPath ?? '/dashboard', { replace: true });
      } else if (result.user && Array.isArray(result.user.identities) && result.user.identities.length === 0) {
        setSignupNotice('An account with this email may already exist or is awaiting verification. Check your inbox or try signing in.');
      } else {
        saveAuthReturnTarget(nextPath);
        setSignupNotice('Check your email and open the confirmation link in this browser.');
      }
    } catch {
      setSignupError('Could not connect to authentication. Please check your connection and try again.');
    }
  }


  return (
    <div className="auth-content">
      <div className="mb-8">
        <h1 className="text-2xl font-heading font-bold text-text-default mb-2">
          Create your space.
        </h1>
        <p className="auth-intro">
          Create your learning space, organize your goals, and grow with others.
        </p>
      </div>

      {!authConfigured && <p className="auth-error mb-5" role="status">{import.meta.env.DEV ? 'Sign-up needs your Supabase project settings. Add the public URL and anon key to apps/web/.env and restart the frontend.' : 'Account creation is currently unavailable. Please contact the site owner.'}</p>}

      <SocialSignIn disabled={isSubmitting} returnTo={nextPath} />

      <form onSubmit={handleSubmit(handleEmailRegister)} noValidate className="space-y-4">
        {/* Display name */}
        <FormField label="Your name" error={errors.displayName?.message}>
          <input
            id="your-name"
            {...register('displayName')}
            type="text"
            autoComplete="name"
            aria-invalid={!!errors.displayName}
            placeholder="Ada Lovelace"
            className={inputClass(!!errors.displayName)}
          />
        </FormField>

        {/* Username */}
        <FormField label="Username" error={errors.username?.message}>
          <div className="relative">
            <input
              id="username"
              {...register('username')}
              type="text"
              autoComplete="username"
              aria-invalid={!!errors.username}
              placeholder="ada_lovelace"
              className={cn(inputClass(!!errors.username), 'pr-9')}
            />
            {/* Availability indicator */}
            {username.length >= 3 && (
              <span className="absolute right-3 top-1/2 -translate-y-1/2">
                {checkingUsername ? (
                  <Loader2 size={14} className="animate-spin text-text-muted" />
                ) : usernameCheck === true ? (
                  <Check size={14} className="text-success" />
                ) : usernameCheck === false ? (
                  <X size={14} className="text-danger" />
                ) : null}
              </span>
            )}
          </div>
          {username.length >= 3 && !checkingUsername && username === usernameInput && usernameCheck === false && (
            <p className="mt-1 text-xs text-danger">That username is taken. Try another.</p>
          )}
        </FormField>

        {/* Email */}
        <FormField label="Email address" error={errors.email?.message}>
          <input
            id="email-address"
            {...register('email')}
            type="email"
            autoComplete="email"
            aria-invalid={!!errors.email}
            placeholder="you@example.com"
            className={inputClass(!!errors.email)}
          />
        </FormField>

        {/* Password */}
        <FormField label="Password" error={errors.password?.message}>
          <div className="relative">
            <input
              id="password"
              {...register('password')}
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              aria-invalid={!!errors.password}
              placeholder="Create a strong password"
              className={cn(inputClass(!!errors.password), 'pr-10')}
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
          {/* Password strength indicator */}
          {password.length > 0 && (
            <div className="mt-2">
              <div className="flex gap-1 mb-1">
                {[1, 2, 3, 4].map((level) => (
                  <div
                    key={level}
                    className={cn(
                      'h-1 flex-1 rounded-full transition-colors duration-200',
                      passwordStrength.score >= level
                        ? strengthColor(passwordStrength.score)
                        : 'bg-border',
                    )}
                  />
                ))}
              </div>
              <p className="text-2xs text-text-muted">{passwordStrength.label}</p>
            </div>
          )}
        </FormField>

        {signupError && <p role="alert" className="auth-error rounded-control bg-danger/10 p-3 text-xs text-danger">{signupError}</p>}
        {signupNotice && <p role="status" className="auth-notice rounded-control bg-success/10 p-3 text-xs text-success">{signupNotice}</p>}

        <button
          type="submit"
          disabled={isSubmitting || (username === usernameInput && usernameCheck === false)}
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
            <><Loader2 size={16} className="animate-spin" />Creating account…</>
          ) : (
            'Create account'
          )}
        </button>

      </form>

      <p className="auth-switch mt-6 text-center text-xs text-text-muted">
        Already have an account?{' '}
        <Link
          to={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : '/login'}
          className="text-primary hover:underline font-medium"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function inputClass(hasError: boolean) {
  return cn(
    'auth-field-input w-full h-12 px-3 rounded-control text-sm bg-background border',
    'text-text-default placeholder:text-text-muted',
    'transition-colors duration-micro focus:outline-none',
    'focus:ring-2 focus:ring-primary focus:ring-offset-0',
    hasError ? 'border-danger focus:ring-danger' : 'border-border focus:border-primary',
  );
}

function FormField({ label, error: _err, children }: { label: string; error?: string | undefined; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={label.toLowerCase().replace(/\s+/g, '-')} className="auth-field-label block text-xs font-medium text-text-secondary mb-1.5">{label}</label>
      {children}
      {_err && <p className="mt-1 text-xs text-danger" role="alert">{_err}</p>}
    </div>
  );
}

type PasswordStrength = { score: number; label: string };

function getPasswordStrength(password: string): PasswordStrength {
  let score = 0;
  if (password.length >= 8) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  const labels = ['Weak', 'Fair', 'Good', 'Strong'];
  return { score, label: labels[score - 1] ?? 'Too short' };
}
function strengthColor(score: number) {
  return score <= 1 ? 'bg-danger' : score === 2 ? 'bg-warning' : score === 3 ? 'bg-success' : 'bg-primary';
}
