import { afterEach, describe, expect, it, vi } from 'vitest';
import { runWithJudge } from '../codeRunner.js';

afterEach(() => vi.unstubAllEnvs());

describe('code execution transport', () => {
  it('sends source and stdin separately with bounded offline execution', async () => {
    vi.stubEnv('JUDGE0_URL', 'https://runner.example.test');
    const send = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: { id: 3, description: 'Accepted' },
        stdout: Buffer.from('42\n').toString('base64'),
        time: '0.01',
        memory: 1024,
      }),
    );
    await expect(
      runWithJudge({ language: 'python', code: 'print(input())', stdin: '42' }, send),
    ).resolves.toMatchObject({ success: true, stdout: '42\n', memoryKb: 1024 });
    const [resource, options] = send.mock.calls[0]!;
    expect(String(resource)).toContain('/submissions?base64_encoded=true');
    expect(options?.redirect).toBe('error');
    expect(JSON.parse(String(options?.body))).toMatchObject({
      source_code: Buffer.from('print(input())').toString('base64'),
      stdin: Buffer.from('42').toString('base64'),
      language_id: 71,
      enable_network: false,
      cpu_time_limit: 2,
      wall_time_limit: 5,
    });
  });

  it('reports busy and unavailable execution without a success result', async () => {
    vi.stubEnv('JUDGE0_URL', 'https://runner.example.test');
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ status: { id: 1, description: 'In Queue' } }));
    const input = { language: 'java', code: 'class Main {}', stdin: '' } as const;
    await expect(runWithJudge(input, send)).rejects.toMatchObject({
      statusCode: 503,
      code: 'RUNNER_BUSY',
    });
    vi.stubEnv('JUDGE0_URL', '');
    await expect(runWithJudge(input, send)).rejects.toMatchObject({
      statusCode: 503,
      code: 'RUNNER_UNAVAILABLE',
    });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
