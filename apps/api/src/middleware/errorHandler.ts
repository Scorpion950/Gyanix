import type { Request, Response, NextFunction } from 'express';

export interface AppError extends Error {
  statusCode?: number;
  code?: string;
  databaseCode?: string;
  probe?: string;
}

/** No credentials or user-provided request data should reach server logs. */
export function sanitizeLogMessage(message: string): string {
  return message
    .replace(/(authorization\s*[:=]\s*)(?:Bearer\s+)?\S+/gi, '$1[REDACTED]')
    .replace(
      /(password|passwd|authorization|access_token|refresh_token|api[_-]?key|secret|apikey)\s*[:=]\s*(?:["'][^"']+["']|[^\s&,}]+)/gi,
      '$1=[REDACTED]',
    )
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:key|token|api_key|apikey|access_token)=)[^&\s]+/gi, '$1[REDACTED]');
}

/**
 * Global error handler.
 * Never exposes stack traces or internal details to the client.
 */
export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction): void {
  // Gracefully handle Zod validation errors
  if (err?.name === 'ZodError' || Array.isArray(err?.issues)) {
    const firstIssue = err.issues?.[0];
    const validationMsg = firstIssue
      ? `${firstIssue.path?.join('.') || 'Field'}: ${firstIssue.message}`
      : 'Validation error';
    res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: validationMsg },
    });
    return;
  }

  const statusCode = err.statusCode ?? 500;
  const code =
    typeof err.code === 'string' && /^[A-Z0-9_]{2,40}$/.test(err.code)
      ? err.code
      : 'INTERNAL_ERROR';

  // Log internally (never log sensitive data like passwords or tokens)
  if (statusCode >= 500 || (statusCode === 403 && err.databaseCode === '42501')) {
    const section =
      req.path.match(
        /^\/api\/(admin|ai|analytics|auth|challenges|coding|feed|health|integrations|learning-paths|messages|notes|notifications|ready|rooms|search|users)(?:\/|$)/,
      )?.[1] ?? 'other';
    const route = req.route?.path;
    const routeTemplate =
      typeof route === 'string' && /^\/[a-zA-Z0-9/_:-]*$/.test(route) ? route : '';
    const base =
      typeof req.baseUrl === 'string' && /^\/api(?:\/[a-z0-9-]+)*$/.test(req.baseUrl)
        ? req.baseUrl
        : '';
    const logPath = base
      ? `${base}${routeTemplate}`
      : routeTemplate === `/${section}` || routeTemplate.startsWith(`/${section}/`)
        ? `/api${routeTemplate}`
        : `/api/${section}${routeTemplate}`;
    const databaseCode =
      typeof err.databaseCode === 'string' && /^[A-Z0-9_]{2,32}$/.test(err.databaseCode)
        ? ` db=${err.databaseCode}`
        : '';
    const probeLabel =
      typeof err.probe === 'string' && /^[a-zA-Z0-9._-]{1,40}$/.test(err.probe)
        ? ` probe=${err.probe}`
        : '';
    // Log the static route and safe codes. Provider messages can contain private data.
    console.error(
      `[error] ${req.method} ${logPath} ${statusCode} ${code}${databaseCode}${probeLabel}`,
    );
  }

  // Only these application codes carry fixed, user-facing upstream error messages.
  const exposed = [
    'AI_UNAVAILABLE',
    'AI_RESPONSE_INVALID',
    'AI_TIMEOUT',
    'AI_CONFIGURATION',
    'YOUTUBE_QUOTA',
    'YOUTUBE_NOT_CONFIGURED',
    'YOUTUBE_CONFIGURATION',
    'YOUTUBE_UNAVAILABLE',
    'YOUTUBE_IMPORT_INCOMPLETE',
    'DATABASE_UNAVAILABLE',
    'DATABASE_SCHEMA_MISMATCH',
    'DATABASE_CONFIGURATION',
    'DATABASE_TIMEOUT',
    'AUTH_UNAVAILABLE',
    'ADMIN_LOOKUP_FAILED',
    'RUNNER_UNAVAILABLE',
    'RUNNER_BUSY',
    'MIGRATION_REQUIRED',
    'STORAGE_UNAVAILABLE',
  ];
  // Generic user-facing message for other server errors
  const message =
    statusCode >= 500 && !exposed.includes(code)
      ? 'Something went wrong on our end. Please try again shortly.'
      : err.message;

  res.status(statusCode).json({
    success: false,
    error: { code, message },
  });
}

export function createError(message: string, statusCode = 500, code = 'ERROR'): AppError {
  const err = new Error(message) as AppError;
  err.statusCode = statusCode;
  err.code = code;
  return err;
}
