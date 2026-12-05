import { describe, expect, it } from 'vitest';
import { sanitizeLogMessage } from '../middleware/errorHandler.js';

describe('server error log redaction', () => {
  it('removes passwords and credentials from error messages', () => {
    const message = 'password: "super-private" authorization=Bearer header-token api_key=mykey secret=another-key';
    const safe = sanitizeLogMessage(message);
    expect(safe).not.toContain('super-private');
    expect(safe).not.toContain('header-token');
    expect(safe).not.toContain('mykey');
    expect(safe).not.toContain('another-key');
    expect(safe).toContain('[REDACTED]');
  });

  it('redacts credentials embedded in request URLs', () => {
    const safe = sanitizeLogMessage('Request failed /videos?part=snippet&key=secretvalue&token=xyz123');
    expect(safe).not.toContain('secretvalue');
    expect(safe).not.toContain('xyz123');
  });
});
