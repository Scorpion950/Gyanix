import type { Request, Response, NextFunction } from 'express';

export interface AppError extends Error {
  statusCode?: number;
  code?: string;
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
export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction): void {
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
  const code = err.code ?? 'INTERNAL_ERROR';

  // Log internally (never log sensitive data like passwords or tokens)
  if (statusCode >= 500) {
    // Keep stack traces and raw provider error objects out of terminal output:
    // their URLs and message fields can contain API keys or submitted passwords.
    console.error(`[error] ${statusCode} Request failed (${sanitizeLogMessage(String(code))})`);
  }

  // Only these application codes carry fixed, user-facing upstream error messages.
  const exposed = [
    'AI_UNAVAILABLE',
    'AI_RESPONSE_INVALID',
    'YOUTUBE_QUOTA',
    'YOUTUBE_NOT_CONFIGURED',
    'YOUTUBE_UNAVAILABLE',
    'DATABASE_UNAVAILABLE',
    'RUNNER_UNAVAILABLE',
    'RUNNER_BUSY',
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
