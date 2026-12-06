import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

if (process.env['VERCEL'] !== '1') {
  config({
    path: ['.env.local', '.env'].map((name) =>
      fileURLToPath(new URL(`../../${name}`, import.meta.url)),
    ),
    quiet: true,
  });
}

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.string().default('3001'),
    // Supabase
    SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
    SUPABASE_ANON_KEY: z.string().min(1, 'SUPABASE_ANON_KEY is required'),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, 'SUPABASE_SERVICE_ROLE_KEY is required'),
    // CORS
    ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
    APP_URL: z.string().url().default('http://localhost:5173'),
    API_URL: z.string().url().default('http://localhost:3001'),
    // AI
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
    // Encryption
    ENCRYPTION_KEY: z.string().optional(),
    // YouTube
    YOUTUBE_API_KEY: z.string().optional(),
    // SMTP
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.coerce.number().int().min(1).max(65535).optional(),
    ),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().email().optional(),
    ),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV !== 'production') return;
    for (const name of ['APP_URL', 'API_URL', 'SUPABASE_URL', 'ALLOWED_ORIGINS'] as const) {
      const urls = value[name].split(',').map((entry) => entry.trim());
      if (
        urls.some((entry) => {
          try {
            const url = new URL(entry);
            return (
              url.protocol !== 'https:' || (name === 'ALLOWED_ORIGINS' && url.origin !== entry)
            );
          } catch {
            return true;
          }
        })
      )
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [name],
          message: 'Use HTTPS URLs in production.',
        });
    }
    if (value.ENCRYPTION_KEY && !/^[a-f0-9]{64}$/i.test(value.ENCRYPTION_KEY)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ENCRYPTION_KEY'],
        message: 'Use a 32-byte hex key.',
      });
    }
  });

function validateEnv() {
  if (process.env['NODE_ENV'] === 'test' || process.env['VITEST']) {
    return {
      NODE_ENV: 'test' as const,
      PORT: '3001',
      SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_ANON_KEY: 'test-anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      ALLOWED_ORIGINS: 'http://localhost:5173',
      APP_URL: 'http://localhost:5173',
      API_URL: 'http://localhost:3001',
      GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-3.5-flash-lite',
      ENCRYPTION_KEY: undefined,
      YOUTUBE_API_KEY: undefined,
      SMTP_HOST: undefined,
      SMTP_PORT: undefined,
      SMTP_USER: undefined,
      SMTP_PASS: undefined,
      SMTP_FROM: undefined,
    };
  }

  const vercelHost =
    process.env['VERCEL_ENV'] === 'production'
      ? process.env['VERCEL_PROJECT_PRODUCTION_URL'] || process.env['VERCEL_URL']
      : process.env['VERCEL_URL'] || process.env['VERCEL_PROJECT_PRODUCTION_URL'];
  const vercelOrigin = vercelHost
    ? `https://${vercelHost.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`
    : undefined;
  const appUrl = process.env['APP_URL']?.trim() || vercelOrigin;
  const normalizedEnv: Record<string, string | undefined> = {
    ...process.env,
    ...(process.env['VERCEL'] === '1' &&
    ['production', 'preview'].includes(process.env['VERCEL_ENV'] ?? '') &&
    !process.env['NODE_ENV']
      ? { NODE_ENV: 'production' }
      : {}),
    ...(appUrl ? { APP_URL: appUrl } : {}),
    ...(!process.env['API_URL']?.trim() && appUrl ? { API_URL: appUrl } : {}),
    ...(!process.env['ALLOWED_ORIGINS']?.trim() && appUrl ? { ALLOWED_ORIGINS: appUrl } : {}),
  };

  const result = EnvSchema.safeParse(normalizedEnv);
  if (!result.success) {
    console.error('[env] ❌ Invalid environment variables:');
    result.error.issues.forEach((issue) => {
      console.error(`  ${issue.path.join('.')}: ${issue.message}`);
    });
    throw new Error('Invalid API configuration.');
  }
  return result.data;
}

export const env = validateEnv();
export type Env = typeof env;
