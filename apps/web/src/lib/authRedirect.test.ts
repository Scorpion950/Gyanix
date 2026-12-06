import { describe, expect, it } from 'vitest';
import { safeReturnPath } from './supabase.ts';

describe('safeReturnPath', () => {
  it('accepts safe relative application paths with query parameters', () => {
    expect(safeReturnPath('/rooms/10000000-0000-4000-8000-000000000001')).toBe(
      '/rooms/10000000-0000-4000-8000-000000000001',
    );
    expect(safeReturnPath('/rooms/abc-123?tab=chat')).toBe('/rooms/abc-123?tab=chat');
  });

  it('rejects external URLs, protocol-relative URLs, and auth routes', () => {
    expect(safeReturnPath(null)).toBeNull();
    expect(safeReturnPath('')).toBeNull();
    expect(safeReturnPath('https://evil.example/rooms/123')).toBeNull();
    expect(safeReturnPath('//evil.example/rooms/123')).toBeNull();
    expect(safeReturnPath('/\\evil.example')).toBeNull();
    expect(safeReturnPath('/login')).toBeNull();
    expect(safeReturnPath('/register?next=/rooms/1')).toBeNull();
    expect(safeReturnPath('/auth/callback?code=abc')).toBeNull();
  });
});
