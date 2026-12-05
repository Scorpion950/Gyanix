import { z } from 'zod';

export const DoubtQuerySchema = z.object({
  lectureTitle: z.string().min(1),
  timestampSeconds: z.number().int().min(0).default(0),
  question: z.string().min(3, 'Question must be at least 3 characters').max(1000),
  contextSnippet: z.string().max(2000).optional(),
});

export const roadmapLanguages = {
  en: 'English',
  hi: 'Hindi',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  ja: 'Japanese',
} as const;

export const GenerateRoadmapSchema = z.object({
  topic: z.string().trim().min(2).max(120),
  targetRole: z.string().trim().max(100).optional(),
  currentSkillLevel: z
    .enum(['absolute_beginner', 'beginner', 'intermediate', 'advanced', 'expert'])
    .default('beginner'),
  weeklyHours: z.number().int().min(1).max(80).default(5),
  targetWeeks: z.number().int().min(1).max(104).default(8),
  outputLanguage: z.enum(['en', 'hi', 'es', 'fr', 'de', 'ja']).default('en'),
  language: z
    .string()
    .regex(/^[a-z]{2}$/)
    .optional(),
});

export const AssessmentQuestionTypeSchema = z.enum(['mcq', 'conceptual', 'code_scenario']);

export const AssessmentQuestionSchema = z.object({
  id: z.string(),
  type: AssessmentQuestionTypeSchema,
  prompt: z.string(),
  codeSnippet: z.string().optional(),
  options: z.array(z.string()).optional(), // for MCQ
  correctOptionIndex: z.number().int().optional(),
  explanation: z.string(),
  difficulty: z.number().int().min(1).max(5),
  metricTarget: z.enum(['learning', 'knowledge', 'practical']).default('knowledge'),
});

export const SubmitAssessmentSchema = z.object({
  assessmentId: z.string().optional(),
  answers: z.record(z.union([z.number(), z.string()])),
});

export type DoubtQueryInput = z.infer<typeof DoubtQuerySchema>;
export type GenerateRoadmapInput = z.input<typeof GenerateRoadmapSchema>;
export type AssessmentQuestionType = z.infer<typeof AssessmentQuestionTypeSchema>;
export type AssessmentQuestion = z.infer<typeof AssessmentQuestionSchema>;
export type SubmitAssessmentInput = z.infer<typeof SubmitAssessmentSchema>;

export const AssessmentFormatSchema = z.enum(['mcq', 'text', 'mixed']);
export const AssessmentRequestSchema = z
  .object({
    topic: z.string().trim().min(2).max(120),
    topics: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
    pathId: z.string().uuid().nullable().optional(),
    difficulty: z.number().int().min(1).max(5).default(3),
    questionType: AssessmentFormatSchema.default('mixed'),
    questionCount: z.number().int().min(1).max(20).default(6),
    timeLimitMinutes: z.number().int().min(1).max(180).nullable().optional(),
  })
  .refine((request) => request.questionType !== 'mixed' || request.questionCount >= 2, {
    path: ['questionCount'],
    message: 'Mixed assessments need at least two questions.',
  });

const questionFields = {
  prompt: z.string().trim().min(12).max(800),
  topic: z.string().trim().min(1).max(100),
  marks: z.number().int().min(1).max(20),
};
export const GeneratedQuestionSchema = z.discriminatedUnion('type', [
  z
    .object({
      ...questionFields,
      type: z.literal('mcq'),
      options: z.array(z.string().trim().min(1).max(450)).length(4),
      correctOptionIndex: z.number().int().min(0).max(3),
      explanation: z.string().trim().min(4).max(1000),
    })
    .strict(),
  z
    .object({
      ...questionFields,
      type: z.literal('written'),
      expectedConcepts: z.array(z.string().trim().min(1).max(180)).min(1).max(8),
      rubric: z.string().trim().min(10).max(1000),
    })
    .strict(),
]);
export const AssessmentAnswersSchema = z
  .object({
    answers: z.record(
      z.string().uuid(),
      z.union([z.number().int().min(0).max(3), z.string().trim().max(8000)]),
    ),
  })
  .refine(({ answers }) => Object.keys(answers).length <= 20);

export type AssessmentRequest = z.infer<typeof AssessmentRequestSchema>;
export type GeneratedQuestion = z.infer<typeof GeneratedQuestionSchema>;
export type AssessmentAnswers = z.infer<typeof AssessmentAnswersSchema>['answers'];
export type PublicAssessmentQuestion =
  | { id: string; type: 'mcq'; prompt: string; topic: string; marks: number; options: string[] }
  | { id: string; type: 'written'; prompt: string; topic: string; marks: number };
export type AssessmentReview = {
  id: string;
  topic: string;
  earned: number;
  maximum: number;
  feedback: string;
  aiGraded: boolean;
  correctOption?: number;
  selectedOption?: number;
};
export type AssessmentResult = {
  id: string;
  score_percent: number;
  completed_at: string;
  review: AssessmentReview[] | null;
};
