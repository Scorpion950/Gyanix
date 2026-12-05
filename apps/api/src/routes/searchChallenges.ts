import { Router, type Request } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { createUserClient } from '../config/supabase.js';
import { assertDb, recordId, visibleRecord } from '../services/database.js';
import { universalSearch } from '../services/searchChallengesService.js';

export const searchChallengesRouter = Router();
const context = (req: Request) => {
  const { user, accessToken } = req as AuthenticatedRequest;
  return { user: user.id, db: createUserClient(accessToken) };
};
const input = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(5).max(2500),
  durationDays: z.number().int().min(1).max(100),
  category: z.string().trim().min(2).max(100),
  learningPathTitle: z.string().max(150).nullish(),
  startsAt: z.string().datetime({ offset: true }).nullish(),
  endsAt: z.string().datetime({ offset: true }).nullish(),
  rules: z.string().max(2000).nullish(),
  goal: z.string().max(1000).nullish(),
});
const fields = (value: z.infer<typeof input>) => ({
  title: value.title,
  description: value.description,
  duration_days: value.durationDays,
  category: value.category,
  learning_path_title: value.learningPathTitle,
  starts_at: value.startsAt,
  ends_at: value.endsAt,
  rules: value.rules,
  goal: value.goal,
});

searchChallengesRouter.get(
  '/search',
  requireAuth,
  rateLimit(40, 60_000),
  asyncRoute(async (req, res) => {
    const q = z.string().trim().min(1).max(100).parse(req.query['q']);
    res.json({ success: true, data: await universalSearch(context(req).db, q) });
  }),
);
searchChallengesRouter.get(
  '/challenges',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user, db } = context(req);
    const [list, participation] = await Promise.all([
      db.from('challenges').select('*').order('created_at', { ascending: false }).limit(100),
      db.from('challenge_participants').select('*').eq('user_id', user),
    ]);
    assertDb(list.error);
    assertDb(participation.error);
    const entries = new Map((participation.data ?? []).map((row) => [row.challenge_id, row]));
    res.json({
      success: true,
      data: (list.data ?? []).map((row) => ({
        ...row,
        isCreator: row.creator_id === user,
        participation: entries.get(row.id) ?? null,
      })),
    });
  }),
);
searchChallengesRouter.post(
  '/challenges',
  requireAuth,
  rateLimit(8, 60_000),
  asyncRoute(async (req, res) => {
    const { user, db } = context(req);
    const value = input.parse(req.body);
    const slug = `${
      value.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60) || 'challenge'
    }-${randomUUID().slice(0, 8)}`;
    const { data, error } = await db
      .from('challenges')
      .insert({ creator_id: user, slug, ...fields(value) })
      .select()
      .single();
    res.status(201).json({ success: true, data: visibleRecord(data, error, 'Challenge') });
  }),
);
searchChallengesRouter.patch(
  '/challenges/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user, db } = context(req);
    const { data, error } = await db
      .from('challenges')
      .update(fields(input.parse(req.body)))
      .eq('id', recordId.parse(req.params['id']))
      .eq('creator_id', user)
      .select()
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Challenge') });
  }),
);
searchChallengesRouter.delete(
  '/challenges/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user, db } = context(req);
    const { data, error } = await db
      .from('challenges')
      .delete()
      .eq('id', recordId.parse(req.params['id']))
      .eq('creator_id', user)
      .select('id')
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Challenge') });
  }),
);
searchChallengesRouter.get(
  '/challenges/:id/participants',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { data, error } = await context(req).db.rpc('challenge_progress', {
      target: recordId.parse(req.params['id']),
    });
    assertDb(error);
    res.json({
      success: true,
      data: (data ?? []).map((row: Record<string, unknown>) => ({
        userId: row['user_id'],
        username: row['username'],
        displayName: row['display_name'],
        avatarUrl: row['avatar_url'],
        currentDay: row['current_day'],
        progressPercent: row['progress_percent'],
        pathTitle: row['path_title'],
        joinedAt: row['joined_at'],
      })),
    });
  }),
);
searchChallengesRouter.post(
  '/challenges/join',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { challengeId } = z.object({ challengeId: recordId }).parse(req.body);
    const { data, error } = await context(req).db.rpc('register_challenge', {
      target: challengeId,
    });
    res.json({ success: true, data: visibleRecord(data, error, 'Challenge registration') });
  }),
);
searchChallengesRouter.post(
  '/challenges/log',
  requireAuth,
  asyncRoute(async (req, res) => {
    const value = z
      .object({
        challengeId: recordId,
        dayNumber: z.number().int().min(1).max(100),
        notes: z.string().trim().min(5).max(2000),
        proofUrl: z
          .string()
          .url()
          .max(600)
          .regex(/^https?:\/\//i)
          .optional(),
      })
      .parse(req.body);
    const { data, error } = await context(req).db.rpc('log_challenge_day', {
      target: value.challengeId,
      day_number: value.dayNumber,
      submission: value.notes,
      proof: value.proofUrl ?? null,
    });
    res.json({ success: true, data: visibleRecord(data, error, 'Challenge progress') });
  }),
);
