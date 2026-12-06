import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

for (const app of ['web', 'api']) {
  const path = new URL(`../apps/${app}/.env`, import.meta.url);
  const example = readFileSync(new URL('.env.example', path), 'utf8');
  const content =
    app === 'api'
      ? example.replace(/^ENCRYPTION_KEY=$/m, `ENCRYPTION_KEY=${randomBytes(32).toString('hex')}`)
      : example;
  try {
    writeFileSync(path, content, { encoding: 'utf8', flag: 'wx' });
    console.info(`Created apps/${app}/.env`);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.info(`apps/${app}/.env already exists`);
  }
}

console.info('Set your Supabase values in both files and follow the README quick start.');
