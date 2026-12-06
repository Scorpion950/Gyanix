import { describe, expect, it, vi } from 'vitest';
import { GenerateRoadmapSchema } from '@gyanix/shared';
import { aiService } from '../service.js';
import { completeJson } from '../assessmentEngine.js';

vi.mock('../assessmentEngine.js', () => ({ completeJson: vi.fn() }));

describe('roadmaps', () => {
  it.each([
    [undefined, 'English'],
    ['fr', 'French'],
  ])('keeps output language independent of videos (%s)', async (outputLanguage, outputName) => {
    const phase = {
      title: 'Arrays',
      topics: ['Indices'],
      hours: 3,
      milestone: 'Read an array',
      exercise: 'Write a loop',
      assessment: 'Explain indexing',
      searchQuery: 'arrays lecture',
    };
    vi.mocked(completeJson).mockResolvedValueOnce({
      prerequisites: [],
      stages: [phase, phase],
      projects: [],
    });
    const insert = vi
      .fn()
      .mockReturnValue({
        select: () => ({ single: async () => ({ data: { id: 'saved' }, error: null }) }),
      });
    const db = { from: () => ({ insert }) } as unknown as Parameters<
      typeof aiService.generateRoadmap
    >[0];
    const input = GenerateRoadmapSchema.parse({ topic: 'Arrays', language: 'hi', outputLanguage });
    await aiService.generateRoadmap(db, 'owner', input);
    expect(completeJson).toHaveBeenLastCalledWith(
      expect.stringContaining('in ' + outputName + ','),
      expect.objectContaining({ lectureLanguage: 'hi' }),
    );
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        preferences: expect.objectContaining({
          outputLanguage: outputLanguage ?? 'en',
          language: 'hi',
        }),
      }),
    );
  });

  it('deletes only the matching ID and owner even when titles are identical', async () => {
    let rows = [
      { id: 'first', user_id: 'owner', topic: 'Arrays' },
      { id: 'second', user_id: 'owner', topic: 'Arrays' },
      { id: 'third', user_id: 'another', topic: 'Arrays' },
    ];
    const db = {
      from: (table: string) => {
        expect(table).toBe('ai_roadmaps');
        const filters: Record<string, string> = {};
        const query = {
          delete: () => query,
          eq: (name: string, value: string) => {
            filters[name] = value;
            return query;
          },
          select: () => query,
          maybeSingle: async () => {
            const row = rows.find(
              (item) => item.id === filters['id'] && item.user_id === filters['user_id'],
            );
            rows = rows.filter((item) => item !== row);
            return { data: row ? { id: row.id } : null, error: null };
          },
        };
        return query;
      },
    } as unknown as Parameters<typeof aiService.deleteRoadmap>[0];
    await expect(aiService.deleteRoadmap(db, 'owner', 'third')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(aiService.deleteRoadmap(db, 'owner', 'first')).resolves.toEqual({ id: 'first' });
    expect(rows.map((row) => row.id)).toEqual(['second', 'third']);
  });
});
