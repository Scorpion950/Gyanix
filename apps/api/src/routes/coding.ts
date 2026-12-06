import { asyncRoute } from '../middleware/asyncRoute.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { createError } from '../middleware/errorHandler.js';
import { supabaseAdmin } from '../config/supabase.js';
import { assertDb, recordId } from '../services/database.js';
import { runInput, runnerStatus, runWithJudge } from '../services/codeRunner.js';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { codingService } from '../services/codingService.js';
import {
  CreatePracticeEntrySchema,
  UpdatePracticeEntrySchema,
  SubmitCodeSchema,
  CreateSnippetSchema,
  UpdateSnippetSchema,
  AICodingAssistSchema,
  normalizeLegacyMarkdown,
} from '@gyanix/shared';

export const codingRouter = Router();

// ─── Problems (Public/Authenticated) ──────────────────────────────────────────

codingRouter.get(
  '/runner',
  requireAuth,
  asyncRoute(async (_req, res) => {
    res.json({ success: true, data: runnerStatus() });
  }),
);
codingRouter.post(
  '/run',
  requireAuth,
  rateLimit(10, 60_000),
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const { data, error } = await supabaseAdmin
      .from('user_settings')
      .select('playground_enabled')
      .eq('user_id', user.id)
      .maybeSingle();
    assertDb(error);
    if (!data?.playground_enabled)
      throw createError('Enable the Code Playground in your profile.', 403, 'PLAYGROUND_DISABLED');
    const execution = await runWithJudge(runInput.parse(req.body));
    res.json({ success: true, data: execution });
  }),
);

codingRouter.get(
  '/problems',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const category = req.query['category'] as string | undefined;
      const difficulty = req.query['difficulty'] ? Number(req.query['difficulty']) : undefined;
      const search = req.query['search'] as string | undefined;

      const problems = await codingService.listProblems({ category, difficulty, search });
      res.json({ success: true, data: problems });
    } catch (err) {
      next(err);
    }
  },
);

codingRouter.get(
  '/problems/:slug',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const slug = String(req.params['slug']);
      const problem = await codingService.getProblemBySlug(slug);
      res.json({
        success: true,
        data: {
          ...problem,
          description: normalizeLegacyMarkdown(problem.description),
          hints: problem.hints?.map(normalizeLegacyMarkdown) ?? [],
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

codingRouter.post(
  '/submit',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const input = SubmitCodeSchema.parse(req.body);
      const result = await codingService.submitSolution(user.id, input);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Practice Tracker ─────────────────────────────────────────────────────────

codingRouter.get(
  '/practice',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const status = typeof req.query['status'] === 'string' ? req.query['status'] : undefined;
    const category = typeof req.query['category'] === 'string' ? req.query['category'] : undefined;
    res.json({
      success: true,
      data: await codingService.listPracticeEntries(user.id, { status, category }),
    });
  }),
);
codingRouter.post(
  '/practice',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    res
      .status(201)
      .json({
        success: true,
        data: await codingService.createPracticeEntry(
          user.id,
          CreatePracticeEntrySchema.parse(req.body),
        ),
      });
  }),
);
codingRouter.patch(
  '/practice/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    res.json({
      success: true,
      data: await codingService.updatePracticeEntry(
        user.id,
        recordId.parse(req.params['id']),
        UpdatePracticeEntrySchema.parse(req.body),
      ),
    });
  }),
);
codingRouter.delete(
  '/practice/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    res.json({
      success: true,
      data: await codingService.deletePracticeEntry(user.id, recordId.parse(req.params['id'])),
    });
  }),
);

codingRouter.get(
  '/snippets',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const snippets = await codingService.listSnippets(user.id);
      res.json({ success: true, data: snippets });
    } catch (err) {
      next(err);
    }
  },
);

codingRouter.post(
  '/snippets',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const input = CreateSnippetSchema.parse(req.body);
      const snippet = await codingService.createSnippet(user.id, input);
      res.json({ success: true, data: snippet });
    } catch (err) {
      next(err);
    }
  },
);

codingRouter.patch(
  '/snippets/:id',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const snippetId = recordId.parse(req.params['id']);
      const input = UpdateSnippetSchema.parse(req.body);
      const updated = await codingService.updateSnippet(user.id, snippetId, input);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

codingRouter.delete(
  '/snippets/:id',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const snippetId = recordId.parse(req.params['id']);
      await codingService.deleteSnippet(user.id, snippetId);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── 4-Step AI Coding Assistant ──────────────────────────────────────────────

codingRouter.post(
  '/assist',
  requireAuth,
  rateLimit(10, 60_000),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = AICodingAssistSchema.parse(req.body);
      const result = await codingService.aiCodingAssist(input);
      res.json({ success: true, data: { ...result, content: normalizeLegacyMarkdown(result.content) } });
    } catch (err) {
      next(err);
    }
  },
);
