import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const migrationsDir = new URL('../supabase/migrations/', import.meta.url);
const workspaceCheckPath = new URL('../supabase/checks/workspace_schema.sql', import.meta.url);

const migrations = (await readdir(migrationsDir))
  .filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name))
  .sort();

if (!migrations.length) {
  throw new Error('No Supabase migrations found.');
}

// 1. Verify full_schema.sql matches all numbered migrations.
execFileSync(
  process.execPath,
  [fileURLToPath(new URL('./build-supabase-schema.mjs', import.meta.url)), '--check'],
  {
    stdio: 'inherit',
  },
);

// 2. Verify supabase/checks/workspace_schema.sql tracks every migration version.
const checkSql = await readFile(workspaceCheckPath, 'utf8');
for (const file of migrations) {
  const version = Number(file.slice(0, 3));
  if (!checkSql.includes(`'${file}'`) || !new RegExp(`\\(\\s*${version}\\s*,`).test(checkSql)) {
    throw new Error(`supabase/checks/workspace_schema.sql is missing marker for ${file}`);
  }
}

// 3. Build cumulative table -> columns map across CREATE TABLE and ALTER TABLE ADD COLUMN statements
// and verify critical schema columns required by the latest API & RPCs exist.
const tableCols = new Map();
const addCol = (table, col) => {
  const t = table.replace(/^public\./i, '').toLowerCase();
  if (!tableCols.has(t)) tableCols.set(t, new Set());
  tableCols.get(t).add(col.toLowerCase());
};

for (const file of migrations) {
  const sql = (await readFile(new URL(file, migrationsDir), 'utf8')).replace(/\r\n/g, '\n');

  for (const match of sql.matchAll(
    /CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\n\);/gi,
  )) {
    const tbl = match[1];
    for (const rawLine of match[2].split('\n')) {
      const line = rawLine.trim();
      if (
        !line ||
        line.startsWith('--') ||
        /^(CONSTRAINT|PRIMARY|UNIQUE|CHECK|FOREIGN)\b/i.test(line)
      ) {
        continue;
      }
      const colMatch = line.match(/^([a-z_][a-z0-9_]*)\s+/i);
      if (colMatch) addCol(tbl, colMatch[1]);
    }
  }

  for (const match of sql.matchAll(/ALTER TABLE (?:public\.)?([a-z_][a-z0-9_]*)([\s\S]*?);/gi)) {
    const tbl = match[1];
    for (const colMatch of match[2].matchAll(
      /ADD COLUMN (?:IF NOT EXISTS )?([a-z_][a-z0-9_]*)\s+/gi,
    )) {
      addCol(tbl, colMatch[1]);
    }
  }
}

const requiredColumns = [
  [
    'profiles',
    [
      'id',
      'auth_user_id',
      'username',
      'display_name',
      'interests',
      'technologies_to_learn',
      'skill_level',
    ],
  ],
  ['user_settings', ['user_id', 'playground_enabled', 'last_seen_at', 'visibility_preferences']],
  [
    'ai_roadmaps',
    ['id', 'user_id', 'topic', 'stages', 'completed_stages', 'created_at', 'updated_at'],
  ],
  ['learning_paths', ['id', 'creator_id', 'visibility', 'cover_url', 'cover_source']],
  ['study_rooms', ['id', 'host_id', 'visibility', 'playback_control_mode', 'is_active']],
  ['posts', ['id', 'author_id', 'community_hidden']],
  ['youtube_integration', ['singleton', 'encrypted_key', 'updated_at']],
];

for (const [table, cols] of requiredColumns) {
  const defined = tableCols.get(table);
  if (!defined) {
    throw new Error(`Migration compatibility check failed: missing table public.${table}`);
  }
  for (const col of cols) {
    if (!defined.has(col)) {
      throw new Error(
        `Migration compatibility check failed: missing column public.${table}.${col}`,
      );
    }
  }
}

console.log(`Migration compatibility verified across ${migrations.length} migrations.`);
