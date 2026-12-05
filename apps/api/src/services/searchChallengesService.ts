import { createUserClient } from '../config/supabase.js';
import { assertDb } from './database.js';
import { DSA_PROBLEMS_CATALOG } from './dsaProblemsData.js';

type Client = ReturnType<typeof createUserClient>;

export async function universalSearch(db: Client, input: string) {
  const escaped = input.replace(/[\\%_]/g, '\\$&');
  const filter = `%${escaped}%`;
  const results = await Promise.all([
    db.from('learning_paths').select('id,title').ilike('title', filter).limit(6),
    db.from('notes').select('id,title').ilike('title', filter).limit(6),
    db.from('communities').select('id,name,slug').ilike('name', filter).limit(6),
    db.from('profiles').select('id,username,display_name').ilike('username', filter).limit(6),
    db.from('ai_roadmaps').select('id,topic').ilike('topic', filter).limit(6),
  ]);
  for (const result of results) assertDb(result.error);
  return [
    ...(results[0].data ?? []).map((row) => ({
      type: 'path',
      id: row.id,
      title: row.title,
      subtitle: 'Learning collection',
      url: `/learning/paths/${row.id}`,
    })),
    ...(results[1].data ?? []).map((row) => ({
      type: 'note',
      id: row.id,
      title: row.title,
      subtitle: 'Saved note',
      url: `/notes?note=${row.id}`,
    })),
    ...(results[2].data ?? []).map((row) => ({
      type: 'community',
      id: row.id,
      title: row.name,
      subtitle: 'Community',
      url: `/feed?community=${row.slug}`,
    })),
    ...(results[3].data ?? []).map((row) => ({
      type: 'user',
      id: row.id,
      title: row.display_name,
      subtitle: `@${row.username}`,
      url: `/u/${row.username}`,
    })),
    ...(results[4].data ?? []).map((row) => ({
      type: 'roadmap',
      id: row.id,
      title: row.topic,
      subtitle: 'AI roadmap',
      url: `/roadmaps?id=${row.id}`,
    })),
    ...DSA_PROBLEMS_CATALOG.filter((row) => row.title.toLowerCase().includes(input.toLowerCase()))
      .slice(0, 6)
      .map((row) => ({
        type: 'problem',
        id: row.slug,
        title: row.title,
        subtitle: 'DSA problem',
        url: `/practice/problems/${row.slug}`,
      })),
  ];
}
