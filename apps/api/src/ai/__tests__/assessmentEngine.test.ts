import { describe, expect, it, vi } from 'vitest';
import { AssessmentRequestSchema } from '@gyanix/shared';
import { generateQuestions, gradeQuestions, publicQuestion } from '../assessmentEngine.js';

const first = {
  type: 'mcq',
  prompt: 'Which matrix operation swaps rows and columns?',
  topic: 'Matrices',
  marks: 2,
  options: ['Transpose', 'Trace', 'Scalar multiplication', 'Row reduction'],
  correctOptionIndex: 0,
  explanation: 'A transpose interchanges each row and its corresponding column.',
};
const second = {
  ...first,
  prompt: 'How is the determinant of a triangular matrix computed?',
  options: [
    'Multiply diagonal entries',
    'Add diagonal entries',
    'Multiply the first row',
    'Add the last column',
  ],
};
const written = {
  type: 'written',
  prompt: 'Explain why a nonzero determinant implies that a square matrix is invertible.',
  topic: 'Invertibility',
  marks: 4,
  expectedConcepts: ['Full rank', 'Independent columns'],
  rubric: 'Two marks each for full rank and independent columns.',
};
const options = (format: string, count: number) =>
  AssessmentRequestSchema.parse({
    topic: 'Linear algebra',
    questionType: format,
    questionCount: count,
  });

describe('assessment engine', () => {
  it('grades only with deterministic MCQ answers and omits the key from public questions', async () => {
    const complete = vi.fn(async () => ({ questions: [first, second] }));
    const questions = await generateQuestions(options('mcq', 2), complete);
    expect(questions.map(publicQuestion)).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ correctOptionIndex: 0 })]),
    );
    expect(questions.map(publicQuestion)[0]).not.toHaveProperty('explanation');
    const model = vi.fn();
    const result = await gradeQuestions(
      questions,
      { [questions[0]!.id]: 0, [questions[1]!.id]: 3 },
      model,
    );
    expect(result.scorePercent).toBe(50);
    expect(result.review.map(({ earned }) => earned)).toEqual([2, 0]);
    expect(model).not.toHaveBeenCalled();
  });

  it('validates written rubric scores and redacts the answer before requesting feedback', async () => {
    const [question] = await generateQuestions(options('text', 1), async () => ({
      questions: [written],
    }));
    expect(publicQuestion(question!)).not.toHaveProperty('rubric');
    expect(publicQuestion(question!)).not.toHaveProperty('expectedConcepts');
    const complete = vi.fn(async () => ({
      grades: [
        { id: question!.id, score: 3, feedback: 'Explain how rank relates to invertibility.' },
      ],
    }));
    const result = await gradeQuestions(
      [question!],
      { [question!.id]: 'Full rank, name@example.test' },
      complete,
    );
    expect(result.scorePercent).toBe(75);
    expect(result.review[0]?.aiGraded).toBe(true);
    expect(JSON.stringify(complete.mock.calls)).not.toContain('name@example.test');
    await expect(
      gradeQuestions([question!], { [question!.id]: 'Full rank' }, async () => ({
        grades: [{ id: question!.id, score: 9, feedback: 'Invalid.' }],
      })),
    ).rejects.toMatchObject({ statusCode: 502 });
  });

  it('preserves valid items and regenerates only missing types in a mixed assessment', async () => {
    const model = vi
      .fn()
      .mockResolvedValueOnce({
        questions: [
          first,
          { ...first, prompt: first.prompt.toUpperCase() },
          { ...second, options: ['same', 'Same', 'different', 'another'] },
          written,
        ],
      })
      .mockResolvedValueOnce({ questions: [second] });
    const questions = await generateQuestions(options('mixed', 3), model);
    expect(questions.filter(({ type }) => type === 'mcq')).toHaveLength(2);
    expect(questions.filter(({ type }) => type === 'written')).toHaveLength(1);
    expect(new Set(questions.map(({ id }) => id)).size).toBe(3);
    expect(model.mock.calls[1]?.[1]).toMatchObject({
      remaining: { mcq: 1, written: 0 },
      accepted: [first.prompt, written.prompt],
    });
  });

  it('rejects provider output with repeated questions, a disclosed answer, or missing types', async () => {
    const invalid = {
      ...first,
      prompt: 'Is the correct operation called Scalar multiplication?',
      correctOptionIndex: 2,
    };
    const model = vi.fn().mockResolvedValue({ questions: [first, first, invalid] });
    await expect(generateQuestions(options('mixed', 3), model)).rejects.toMatchObject({
      statusCode: 502,
    });
    expect(model).toHaveBeenCalledTimes(3);
  });
});
