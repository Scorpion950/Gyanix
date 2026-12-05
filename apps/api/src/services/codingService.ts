import { createError } from '../middleware/errorHandler.js';
import { assertDb, visibleRecord } from './database.js';
import { supabaseAdmin } from '../config/supabase.js';
import { aiRegistry } from '../ai/registry.js';
import { privacyFilter } from '../ai/privacyFilter.js';
import { DSA_PROBLEMS_CATALOG } from './dsaProblemsData.js';
import type {
  CreatePracticeEntryInput,
  UpdatePracticeEntryInput,
  SubmitCodeInput,
  CreateSnippetInput,
  UpdateSnippetInput,
  AICodingAssistInput,
} from '@gyanix/shared';

type ProblemFilters = {
  category?: string | undefined;
  difficulty?: number | undefined;
  search?: string | undefined;
};
function filterCatalog(filters?: ProblemFilters) {
  let list = DSA_PROBLEMS_CATALOG;
  if (filters?.category && filters.category !== 'all') {
    list = list.filter((p) => p.category.toLowerCase() === filters.category!.toLowerCase());
  }
  if (filters?.difficulty) {
    list = list.filter((p) => p.difficulty === filters.difficulty);
  }
  if (filters?.search) {
    const q = filters.search.toLowerCase();
    list = list.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }
  return list;
}

export const codingService = {
  // Pre-seed some popular starter problems
  async listProblems(filters?: ProblemFilters) {
    try {
      let query = supabaseAdmin
        .from('coding_problems')
        .select('id,title,slug,category,difficulty')
        .eq('is_published', true)
        .order('difficulty', { ascending: true });

      if (filters?.category) {
        query = query.eq('category', filters.category);
      }
      if (filters?.difficulty) {
        query = query.eq('difficulty', filters.difficulty);
      }
      if (filters?.search) {
        query = query.ilike('title', `%${filters.search}%`);
      }

      const { data, error } = await query;
      if (!error && data) {
        const builtIn = new Set(DSA_PROBLEMS_CATALOG.map((problem) => problem.slug));
        const custom = data.filter((problem) => !builtIn.has(problem.slug));
        return [...custom, ...filterCatalog(filters)];
      }
    } catch (_err) {}

    return filterCatalog(filters);
  },

  async getProblemBySlug(slug: string) {
    try {
      const { data, error } = await supabaseAdmin
        .from('coding_problems')
        .select('*')
        .eq('slug', slug)
        .eq('is_published', true)
        .single();

      if (!error && data) return data;
    } catch (_err) {}

    const found = DSA_PROBLEMS_CATALOG.find((p) => p.slug === slug);
    if (found) {
      return {
        ...found,
        starter_code: found.starter_templates,
      };
    }

    throw createError('Practice problem not found.', 404, 'NOT_FOUND');
  },

  /**
   * List user's practice tracker entries
   */
  async listPracticeEntries(
    userId: string,
    filters?: { status?: string | undefined; category?: string | undefined },
  ) {
    let query = supabaseAdmin
      .from('practice_entries')
      .select('*')
      .eq('user_id', userId)
      .order('last_practiced_at', { ascending: false })
      .limit(1000);
    if (filters?.status) query = query.eq('status', filters.status);
    if (filters?.category) query = query.eq('category', filters.category);
    const { data, error } = await query;
    assertDb(error);
    return data ?? [];
  },

  async createPracticeEntry(userId: string, input: CreatePracticeEntryInput) {
    const { data, error } = await supabaseAdmin.rpc('record_practice_entry', {
      owner: userId,
      entry: {
        problem_id: input.problemId,
        external_url: input.externalUrl || null,
        title: input.title,
        platform: input.platform,
        category: input.category,
        difficulty: input.difficulty,
        status: input.status,
        time_spent_seconds: input.timeSpentSeconds,
        solution_notes: input.solutionNotes || null,
        language: input.language,
        bookmarked: input.bookmarked,
        revision_at: input.revisionAt ?? null,
      },
    });
    return visibleRecord(data, error, 'Practice record');
  },

  async updatePracticeEntry(userId: string, entryId: string, input: UpdatePracticeEntryInput) {
    const updates = {
      status: input.status,
      time_spent_seconds: input.timeSpentSeconds,
      solution_notes: input.solutionNotes,
      difficulty: input.difficulty,
      category: input.category,
      language: input.language,
      bookmarked: input.bookmarked,
      revision_at: input.revisionAt,
      updated_at: new Date().toISOString(),
      ...(input.status && { last_practiced_at: new Date().toISOString() }),
    };
    const { data, error } = await supabaseAdmin
      .from('practice_entries')
      .update(updates)
      .eq('id', entryId)
      .eq('user_id', userId)
      .select()
      .maybeSingle();
    return visibleRecord(data, error, 'Practice record');
  },

  async deletePracticeEntry(userId: string, entryId: string) {
    const { data, error } = await supabaseAdmin
      .from('practice_entries')
      .delete()
      .eq('id', entryId)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();
    return visibleRecord(data, error, 'Practice record');
  },

  /**
   * Record a code submission attempt
   */
  async submitSolution(userId: string, input: SubmitCodeInput) {
    const catalogProblem = DSA_PROBLEMS_CATALOG.find((problem) => problem.id === input.problemId);
    let problemId = input.problemId;
    if (catalogProblem) {
      const {
        title,
        slug,
        description,
        difficulty,
        category,
        starter_templates,
        test_cases,
        hints,
      } = catalogProblem;
      const existing = await supabaseAdmin
        .from('coding_problems')
        .select('id,is_published')
        .eq('slug', slug)
        .maybeSingle();
      assertDb(existing.error);
      if (!existing.data) {
        const prepared = await supabaseAdmin
          .from('coding_problems')
          .upsert(
            {
              title,
              slug,
              description,
              difficulty,
              category,
              starter_templates,
              test_cases,
              hints,
            },
            { onConflict: 'slug', ignoreDuplicates: true },
          );
        assertDb(prepared.error);
      }
      const stored = await supabaseAdmin
        .from('coding_problems')
        .select('id')
        .eq('slug', slug)
        .eq('is_published', true)
        .maybeSingle();
      problemId = visibleRecord(stored.data, stored.error, 'Practice problem').id;
    } else {
      const { data, error } = await supabaseAdmin
        .from('coding_problems')
        .select('id')
        .eq('id', problemId)
        .eq('is_published', true)
        .maybeSingle();
      visibleRecord(data, error, 'Practice problem');
    }
    const { data, error } = await supabaseAdmin
      .from('coding_submissions')
      .insert({
        user_id: userId,
        problem_id: problemId,
        language: input.language,
        code: input.code,
        status: input.status,
        execution_time_ms: input.executionTimeMs,
        passed_tests: input.passedTests,
        total_tests: input.totalTests,
        stdout: input.stdout || null,
        error_message: input.errorMessage || null,
      })
      .select()
      .single();
    return visibleRecord(data, error, 'Practice submission');
  },

  /**
   * User code snippets
   */
  async listSnippets(userId: string) {
    const { data, error } = await supabaseAdmin
      .from('code_snippets')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(100);
    assertDb(error);
    return data ?? [];
  },

  async createSnippet(userId: string, input: CreateSnippetInput) {
    const { data, error } = await supabaseAdmin
      .from('code_snippets')
      .insert({
        user_id: userId,
        title: input.title,
        code: input.code,
        language: input.language,
        is_public: input.isPublic,
      })
      .select()
      .single();
    return visibleRecord(data, error, 'Snippet');
  },

  async updateSnippet(userId: string, id: string, input: UpdateSnippetInput) {
    const { data, error } = await supabaseAdmin
      .from('code_snippets')
      .update({
        title: input.title,
        code: input.code,
        language: input.language,
        is_public: input.isPublic,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .eq('id', id)
      .select()
      .maybeSingle();
    return visibleRecord(data, error, 'Snippet');
  },

  async deleteSnippet(userId: string, id: string) {
    const { data, error } = await supabaseAdmin
      .from('code_snippets')
      .delete()
      .eq('user_id', userId)
      .eq('id', id)
      .select('id')
      .maybeSingle();
    return visibleRecord(data, error, 'Snippet');
  },

  /**
   * Progressive 4-Step AI Coding Assistant
   */
  async aiCodingAssist(input: AICodingAssistInput) {
    try {
      const adapter = aiRegistry.getAdapter();
      const sanitizedCode = privacyFilter.sanitizeText(input.userCode);
      const sanitizedTitle = privacyFilter.sanitizeText(input.problemTitle);
      const sanitizedDesc = privacyFilter.sanitizeText(input.problemDescription);

      let systemInstruction = '';
      let userPrompt = '';

      switch (input.step) {
        case 1:
          systemInstruction = `You are a calm, pedagogical senior software engineer. The user is writing ${input.language} for "${sanitizedTitle}". Explain the runtime or logical error in clear, concise terms WITHOUT providing the corrected code.`;
          userPrompt = `Problem: ${sanitizedDesc}\nError: ${privacyFilter.sanitizeText(input.errorMessage ?? 'No error message provided')}\nCode:\n${sanitizedCode}`;
          break;
        case 2:
          systemInstruction = `Provide a small conceptual hint or an edge-case to consider (e.g. empty inputs, duplicates, boundaries). Do NOT give code.`;
          userPrompt = `Problem: ${sanitizedTitle}\nCode:\n${sanitizedCode}`;
          break;
        case 3:
          systemInstruction = `Describe two distinct algorithmic approaches to solve "${sanitizedTitle}". Compare their Time and Space complexity (Big-O).`;
          userPrompt = `Problem: ${sanitizedTitle}`;
          break;
        case 4:
        default:
          systemInstruction = `Provide an optimal, clean, well-commented solution in ${input.language} for "${sanitizedTitle}". Explain line-by-line with complexity.`;
          userPrompt = `Problem: ${sanitizedTitle}\nDescription: ${sanitizedDesc}`;
          break;
      }

      const response = await adapter.complete({
        messages: [{ role: 'user', content: userPrompt }],
        systemPrompt: systemInstruction,
        temperature: 0.3,
      });

      return {
        step: input.step,
        content: response.content,
        model: response.model,
      };
    } catch (error) {
      if (error instanceof Error && 'statusCode' in error) throw error;
      throw createError('The coding assistant is temporarily unavailable.', 503, 'AI_UNAVAILABLE');
    }
  },
};
