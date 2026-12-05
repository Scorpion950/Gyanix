import { rateLimit } from '../middleware/rateLimit.js';
import { AssessmentAnswersSchema, AssessmentRequestSchema } from '@gyanix/shared';
import { Router } from 'express';
import { supabaseAdmin, createUserClient } from '../config/supabase.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { createError } from '../middleware/errorHandler.js';
import { assertDb, recordId, visibleRecord } from '../services/database.js';
import {
  generateQuestions,
  gradeQuestions,
  publicQuestion,
  readQuestions,
} from '../ai/assessmentEngine.js';

export const assessmentsRouter = Router();
const columns = 'id, title, path_id, configuration, started_at, difficulty_level, created_at';
const attemptColumns = 'id, assessment_id, score_percent, completed_at, review';
const deadline = (started: string | null, minutes?: number | null) =>
  started && minutes
    ? new Date(new Date(started).getTime() + minutes * 60_000).toISOString()
    : null;

async function getAssessment(id: string, ownerId: string) {
  const { data, error } = await supabaseAdmin
    .from('assessments')
    .select(`${columns}, questions, draft_answers`)
    .eq('id', id)
    .eq('owner_id', ownerId)
    .maybeSingle();
  return visibleRecord(data, error, 'Assessment');
}

async function getResult(id: string, ownerId: string) {
  const { data, error } = await supabaseAdmin
    .from('assessment_attempts')
    .select(attemptColumns)
    .eq('assessment_id', id)
    .eq('user_id', ownerId)
    .not('review', 'is', null)
    .maybeSingle();
  assertDb(error);
  return data;
}

assessmentsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const [assessments, attempts] = await Promise.all([
      supabaseAdmin
        .from('assessments')
        .select(columns)
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50),
      supabaseAdmin
        .from('assessment_attempts')
        .select('assessment_id,score_percent,completed_at,assessments(title)')
        .eq('user_id', user.id)
        .order('completed_at', { ascending: false })
        .limit(100),
    ]);
    assertDb(assessments.error);
    assertDb(attempts.error);
    res.json({ success: true, data: { assessments: assessments.data, attempts: attempts.data } });
  }),
);

assessmentsRouter.post(
  '/generate',
  rateLimit(4, 60_000),
  asyncRoute(async (req, res) => {
    const { user, accessToken } = req as AuthenticatedRequest;
    const input = AssessmentRequestSchema.parse(req.body);
    if (input.pathId) {
      const { data, error } = await createUserClient(accessToken)
        .from('learning_paths')
        .select('id')
        .eq('id', input.pathId)
        .maybeSingle();
      visibleRecord(data, error, 'Learning collection');
    }
    const questions = await generateQuestions(input);
    const { data, error } = await supabaseAdmin
      .from('assessments')
      .insert({
        owner_id: user.id,
        path_id: input.pathId ?? null,
        title: `${input.topic} assessment`,
        difficulty_level: input.difficulty,
        configuration: input,
        questions,
      })
      .select(columns)
      .single();
    res.status(201).json({ success: true, data: visibleRecord(data, error, 'Assessment') });
  }),
);

assessmentsRouter.get(
  '/:id',
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const id = recordId.parse(req.params['id']);
    const [assessment, result] = await Promise.all([
      getAssessment(id, user.id),
      getResult(id, user.id),
    ]);
    const { questions, ...summary } = assessment;
    res.json({
      success: true,
      data: {
        ...summary,
        result,
        deadline: deadline(summary.started_at, summary.configuration?.timeLimitMinutes),
        questions: summary.started_at ? readQuestions(questions).map(publicQuestion) : [],
      },
    });
  }),
);

assessmentsRouter.post(
  '/:id/start',
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const id = recordId.parse(req.params['id']);
    const { error } = await supabaseAdmin
      .from('assessments')
      .update({ started_at: new Date().toISOString() })
      .eq('id', id)
      .eq('owner_id', user.id)
      .is('started_at', null);
    assertDb(error);
    const assessment = await getAssessment(id, user.id);
    const { questions, ...summary } = assessment;
    res.json({
      success: true,
      data: {
        ...summary,
        result: await getResult(id, user.id),
        deadline: deadline(summary.started_at, summary.configuration?.timeLimitMinutes),
        questions: readQuestions(questions).map(publicQuestion),
      },
    });
  }),
);

assessmentsRouter.patch(
  '/:id/draft',
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const id = recordId.parse(req.params['id']);
    const assessment = await getAssessment(id, user.id);
    const { answers } = AssessmentAnswersSchema.parse(req.body);
    const expires = deadline(assessment.started_at, assessment.configuration?.timeLimitMinutes);
    if (
      !assessment.started_at ||
      (expires && Date.now() >= Date.parse(expires)) ||
      (await getResult(id, user.id))
    ) {
      throw createError('This assessment is closed.', 409, 'ASSESSMENT_CLOSED');
    }
    const questions = readQuestions(assessment.questions);
    for (const [key, answer] of Object.entries(answers)) {
      const question = questions.find(({ id: questionId }) => questionId === key);
      if (
        !question ||
        (question.type === 'mcq' ? typeof answer !== 'number' : typeof answer !== 'string')
      ) {
        throw createError('An answer does not match its question.', 400, 'INVALID_ANSWER');
      }
    }
    const { error } = await supabaseAdmin
      .from('assessments')
      .update({ draft_answers: answers })
      .eq('id', id)
      .eq('owner_id', user.id);
    assertDb(error);
    res.json({ success: true, data: null });
  }),
);

assessmentsRouter.post(
  '/:id/submit',
  rateLimit(8, 60_000),
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const id = recordId.parse(req.params['id']);
    const assessment = await getAssessment(id, user.id);
    const prior = await getResult(id, user.id);
    if (prior) {
      res.json({ success: true, data: prior });
      return;
    }
    if (!assessment.started_at)
      throw createError('Start the assessment before submitting.', 409, 'ASSESSMENT_NOT_STARTED');
    const submitted = AssessmentAnswersSchema.parse(req.body);
    const expires = deadline(assessment.started_at, assessment.configuration?.timeLimitMinutes);
    const { answers } =
      expires && Date.now() >= Date.parse(expires)
        ? AssessmentAnswersSchema.parse({ answers: assessment.draft_answers })
        : submitted;

    const { review, scorePercent } = await gradeQuestions(
      readQuestions(assessment.questions),
      answers,
    );
    const { data, error } = await supabaseAdmin
      .from('assessment_attempts')
      .insert({
        user_id: user.id,
        assessment_id: id,
        score_percent: scorePercent,
        learning_score: 0,
        knowledge_score: scorePercent,
        practical_score: 0,
        answers,
        review,
      })
      .select(attemptColumns)
      .single();
    if (error?.code === '23505') {
      const finalized = await getResult(id, user.id);
      if (finalized) {
        res.json({ success: true, data: finalized });
        return;
      }
    }
    res.status(201).json({ success: true, data: visibleRecord(data, error, 'Result') });
  }),
);
