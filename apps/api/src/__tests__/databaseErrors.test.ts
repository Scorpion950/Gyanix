import { vi, describe, expect, it } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { databaseError } from '../services/database.js';
import { errorHandler } from '../middleware/errorHandler.js';

describe('database error responses', () => {
  it.each([
    ['PGRST205', 500, 'DATABASE_SCHEMA_MISMATCH'],
    ['PGRST202', 500, 'DATABASE_SCHEMA_MISMATCH'],
    ['42703', 500, 'DATABASE_SCHEMA_MISMATCH'],
    ['42501', 403, 'FORBIDDEN'],
    ['22P02', 400, 'INVALID_DATABASE_INPUT'],
    ['23505', 409, 'CONFLICT'],
    ['PGRST002', 503, 'DATABASE_UNAVAILABLE'],
    ['TRANSPORT_TIMEOUT', 504, 'DATABASE_TIMEOUT'],
    ['TRANSPORT_NETWORK', 503, 'DATABASE_UNAVAILABLE'],
    ['XX000', 500, 'DATABASE_QUERY_FAILED'],
  ])('classifies %s as HTTP %i', (databaseCode, statusCode, code) => {
    expect(databaseError({ code: databaseCode })).toMatchObject({ databaseCode, statusCode, code });
  });

  it('logs the safe code and route template without the database message or request values', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const req = { method: 'GET', path: '/api/users/private-name', route: { path: '/:username' } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    try {
      errorHandler(
        databaseError({ code: 'PGRST205', message: 'private credential and record' }),
        req as Request, res as unknown as Response, vi.fn() as NextFunction,
      );
      expect(log).toHaveBeenCalledWith('[error] GET /api/users/:username 500 DATABASE_SCHEMA_MISMATCH db=PGRST205');
      expect(JSON.stringify(res.json.mock.calls)).not.toContain('private');
    } finally {
      log.mockRestore();
    }
  });

  it('logs /api/ready without duplicating the route segment and includes probe diagnostics', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const req = {
      method: 'GET',
      baseUrl: '/api',
      path: '/api/ready',
      route: { path: '/ready' },
    };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    try {
      errorHandler(
        databaseError({ code: '42703', message: 'column ai_roadmaps.updated_at does not exist' }, 'ai_roadmaps.updated_at'),
        req as Request, res as unknown as Response, vi.fn() as NextFunction,
      );
      expect(log).toHaveBeenCalledWith(
        '[error] GET /api/ready 500 DATABASE_SCHEMA_MISMATCH db=42703 probe=ai_roadmaps.updated_at',
      );
    } finally {
      log.mockRestore();
    }
  });
});
