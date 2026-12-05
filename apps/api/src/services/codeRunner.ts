import { z } from 'zod';
import { createError } from '../middleware/errorHandler.js';

const languages = {
  java: { id: 62, label: 'Java' },
  python: { id: 71, label: 'Python' },
  cpp: { id: 54, label: 'C++' },
  javascript: { id: 63, label: 'JavaScript' },
  c: { id: 50, label: 'C' },
};
export const runInput = z.object({
  language: z.enum(['java', 'python', 'cpp', 'javascript', 'c']),
  code: z.string().min(1).max(50_000),
  stdin: z.string().max(12_000).default(''),
});
type RunInput = z.infer<typeof runInput>;

function runnerEndpoint() {
  const value = process.env['JUDGE0_URL']?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return null;
    if (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
      return url;
  } catch {
    /* Invalid deployment configuration. */
  }
  return null;
}

export function runnerStatus() {
  return {
    configured: Boolean(runnerEndpoint()),
    languages: Object.entries(languages).map(([id, item]) => ({ id, label: item.label })),
  };
}

const output = z.object({
  status: z.object({ id: z.number(), description: z.string() }),
  time: z.string().nullish(),
  memory: z.number().nullish(),
  stdout: z.string().nullish(),
  stderr: z.string().nullish(),
  compile_output: z.string().nullish(),
  message: z.string().nullish(),
});
const encode = (input: string) => Buffer.from(input).toString('base64');
const decode = (input?: string | null) =>
  input ? Buffer.from(input.slice(0, 60_000), 'base64').toString('utf8').slice(0, 24_000) : '';

export async function runWithJudge(input: RunInput, send: typeof fetch = fetch) {
  const base = runnerEndpoint();
  if (!base)
    throw createError(
      'Configure an isolated code execution service for this workspace.',
      503,
      'RUNNER_UNAVAILABLE',
    );
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/$/, '')}/submissions`;
  url.search = new URLSearchParams({
    base64_encoded: 'true',
    wait: 'true',
    fields: 'stdout,stderr,compile_output,message,time,memory,status',
  }).toString();
  const token = process.env['JUDGE0_TOKEN']?.trim();
  const response = await send(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json', ...(token && { 'X-Auth-Token': token }) },
    body: JSON.stringify({
      source_code: encode(input.code),
      stdin: encode(input.stdin),
      language_id: languages[input.language].id,
      enable_network: false,
      cpu_time_limit: 2,
      wall_time_limit: 5,
      memory_limit: 256_000,
      max_file_size: 256,
      max_processes_and_or_threads: 64,
    }),
  }).catch(() => null);
  if (!response || !response.ok)
    throw createError(
      'Code execution is temporarily unavailable. Try again.',
      503,
      'RUNNER_UNAVAILABLE',
    );
  const result = output.safeParse(await response.json().catch(() => null));
  if (!result.success || result.data.status.id <= 2)
    throw createError('The execution service did not complete this run.', 503, 'RUNNER_BUSY');
  const data = result.data;
  return {
    success: data.status.id === 3,
    status: data.status.description,
    seconds: data.time,
    memoryKb: data.memory,
    stdout: decode(data.stdout),
    error: [
      decode(data.compile_output),
      decode(data.stderr),
      data.status.id === 13 ? 'Execution service error.' : decode(data.message),
    ]
      .filter(Boolean)
      .join('\n'),
  };
}
