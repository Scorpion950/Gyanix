import { Select } from '@/components/ui/ValuePicker.tsx';
import { Markdown } from '@/components/ui/Markdown.tsx';
import { normalizeLegacyMarkdown } from '@gyanix/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ChevronRight, Clock } from 'lucide-react';
import type {
  AssessmentAnswers,
  AssessmentRequest,
  AssessmentResult,
  PublicAssessmentQuestion,
} from '@gyanix/shared';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { formatTimestamp } from '@/lib/utils.ts';

type Summary = {
  id: string;
  title: string;
  started_at: string | null;
  configuration: AssessmentRequest;
  created_at: string;
};
type Detail = Summary & {
  questions: PublicAssessmentQuestion[];
  result: AssessmentResult | null;
  deadline: string | null;
  draft_answers: AssessmentAnswers;
};
type History = {
  assessments: Summary[];
  attempts: {
    assessment_id: string;
    score_percent: number;
    completed_at: string;
    assessments: { title: string } | null;
  }[];
};
const formats = [
  { id: 'mcq', label: 'Multiple choice' },
  { id: 'text', label: 'Written' },
  { id: 'mixed', label: 'Mixed' },
] as const;

export function AssessmentRunnerView() {
  const { id } = useParams();
  return id ? <AssessmentPage id={id} key={id} /> : <AssessmentLibrary />;
}

function AssessmentLibrary() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.session?.user.id);
  const [format, setFormat] = useState<AssessmentRequest['questionType']>('mixed');
  const history = useQuery({
    queryKey: ['assessment-history', user],
    queryFn: ({ signal }) => apiRequest<History>('/ai/assessments', { signal }),
  });
  const generate = useMutation({
    mutationFn: (input: AssessmentRequest) =>
      apiRequest<Summary>('/ai/assessments/generate', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: ({ id }) => navigate(`/assessments/${id}`),
  });

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const time = Number(values.get('time'));
    generate.mutate({
      topic: String(values.get('subject')).trim(),
      topics: String(values.get('topics'))
        .split(',')
        .map((topic) => topic.trim())
        .filter(Boolean),
      difficulty: Number(values.get('difficulty')),
      questionCount: Number(values.get('count')),
      questionType: format,
      timeLimitMinutes: time || null,
    });
  }

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>Assessments</h1>
          <p>Test your understanding of any subject and see what to review next.</p>
        </div>
      </header>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,.75fr)]">
        <Card className="p-4 sm:p-6">
          <form onSubmit={create} className="space-y-4">
            <h2 className="text-lg font-bold">Create an assessment</h2>
            <label className="grid gap-1">
              Subject
              <Input
                name="subject"
                required
                minLength={2}
                maxLength={120}
                placeholder="e.g. Probability"
              />
            </label>
            <label className="grid gap-1">
              Topics{' '}
              <Input
                name="topics"
                maxLength={350}
                placeholder="e.g. Random variables, Bayes’ rule"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1">
                Difficulty
                <Select
                  name="difficulty"
                  defaultValue="3"
                  options={['Foundations', 'Elementary', 'Intermediate', 'Advanced', 'Expert'].map(
                    (label, index) => ({ value: String(index + 1), label: label }),
                  )}
                />
              </label>
              <label className="grid gap-1">
                Format
                <Select
                  value={format}
                  onValueChange={(value) => setFormat(value as AssessmentRequest['questionType'])}
                  options={formats.map(({ id, label }) => ({ value: id, label }))}
                />
              </label>
              <label className="grid gap-1">
                Number of questions
                <Input
                  type="number"
                  name="count"
                  min={format === 'mixed' ? 2 : 1}
                  max={20}
                  defaultValue={6}
                  required
                />
              </label>
              <label className="grid gap-1">
                Time limit in minutes
                <Input type="number" name="time" min={1} max={180} placeholder="Optional" />
              </label>
            </div>
            {generate.error && (
              <p role="alert" className="text-danger">
                {generate.error.message}
              </p>
            )}
            <Button type="submit" isLoading={generate.isPending}>
              Generate assessment
            </Button>
          </form>
        </Card>
        <Card className="min-w-0 space-y-4 p-4 sm:p-6">
          <h2 className="text-lg font-bold">Assessment history</h2>
          {history.isPending && <p role="status">Loading assessments…</p>}
          {history.error && (
            <p role="alert">
              Could not load assessments.{' '}
              <Button variant="link" onClick={() => void history.refetch()}>
                Retry
              </Button>
            </p>
          )}
          {!history.data?.assessments.length && history.isSuccess && (
            <p className="text-text-muted">New assessments will appear here.</p>
          )}
          <ul className="divide-y divide-border">
            {history.data?.assessments.map((assessment) => {
              const attempt = history.data.attempts.find(
                (item) => item.assessment_id === assessment.id,
              );
              return (
                <li key={assessment.id}>
                  <Link
                    className="workspace-list-row justify-between"
                    to={`/assessments/${assessment.id}`}
                  >
                    <span className="truncate">{assessment.title}</span>
                    <span className="shrink-0 text-sm text-primary">
                      {attempt
                        ? `${attempt.score_percent}%`
                        : assessment.started_at
                          ? 'Resume'
                          : 'Start'}{' '}
                      <ChevronRight size={14} className="inline" />
                    </span>
                  </Link>
                </li>
              );
            })}
            {history.data?.attempts
              .filter(
                (attempt) =>
                  !history.data.assessments.some((item) => item.id === attempt.assessment_id),
              )
              .map((attempt) => (
                <li
                  key={`${attempt.assessment_id}-${attempt.completed_at}`}
                  className="workspace-list-row justify-between"
                >
                  <span className="truncate">
                    {attempt.assessments?.title ?? 'Previous assessment'}
                  </span>
                  <span>{attempt.score_percent}%</span>
                </li>
              ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function AssessmentPage({ id }: { id: string }) {
  const cache = useQueryClient();
  const user = useAuthStore((state) => state.session?.user.id);
  const queryKey = ['assessment', user, id];
  const endpoint = `/ai/assessments/${id}`;
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => apiRequest<Detail>(endpoint, { signal }),
    staleTime: 60_000,
  });
  const start = useMutation({
    mutationFn: () => apiRequest<Detail>(`${endpoint}/start`, { method: 'POST' }),
    onSuccess: (data) => cache.setQueryData(queryKey, data),
  });
  const [changes, setChanges] = useState<AssessmentAnswers | null>(null);
  const [draftError, setDraftError] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [index, setIndex] = useState(0);
  const [now, setNow] = useState(Date.now);
  const assessment = query.data;
  const answers = changes ?? assessment?.draft_answers ?? {};
  const result = assessment?.result;
  const expiresAt = assessment?.deadline ? Date.parse(assessment.deadline) : null;
  const remaining = expiresAt === null ? null : Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const expired = remaining === 0;
  const submit = useMutation({
    mutationFn: () =>
      apiRequest<AssessmentResult>(`${endpoint}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      }),
    onSuccess: (data) => {
      setConfirmSubmit(false);
      cache.setQueryData<Detail>(queryKey, (value) => value && { ...value, result: data });
      void cache.invalidateQueries({ queryKey: ['assessment-history', user] });
    },
  });

  useEffect(() => {
    if (!expiresAt || result) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [expiresAt, result]);

  useEffect(() => {
    if (!changes || expired || result) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void apiRequest(`${endpoint}/draft`, {
        method: 'PATCH',
        body: JSON.stringify({ answers: changes }),
        signal: controller.signal,
      })
        .then(() => setDraftError(false))
        .catch(() => {
          if (!controller.signal.aborted) setDraftError(true);
        });
    }, 450);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [changes, endpoint, expired, result]);

  const questions = assessment?.questions ?? [];
  const question = questions[index];
  const answered = questions.filter(
    ({ id: key }) => typeof answers[key] === 'number' || Boolean(String(answers[key] ?? '').trim()),
  ).length;

  return (
    <div className="workspace-page mx-auto max-w-4xl">
      <Link className="inline-flex items-center gap-2 text-primary" to="/assessments">
        <ArrowLeft size={16} />
        All assessments
      </Link>
      <header className="workspace-page-header">
        <div>
          <h1>{assessment?.title ?? 'Assessment'}</h1>
          {assessment && (
            <p>
              {formats.find((format) => format.id === assessment.configuration.questionType)?.label}{' '}
              · {assessment.configuration.questionCount} questions
            </p>
          )}
        </div>
        {remaining !== null && !result && (
          <span className="inline-flex items-center gap-2 font-mono tabular-nums">
            <Clock size={16} />
            {formatTimestamp(remaining)}
          </span>
        )}
      </header>
      {query.isPending && <p role="status">Loading assessment…</p>}
      {query.error && (
        <p className="text-danger" role="alert">
          {query.error.message}
        </p>
      )}
      {assessment && !assessment.started_at && (
        <Card className="space-y-4 p-6">
          <p>
            {assessment.configuration.timeLimitMinutes
              ? `Your ${assessment.configuration.timeLimitMinutes}-minute timer starts when you begin.`
              : 'Take this assessment at your own pace.'}
          </p>
          {start.error && (
            <p className="text-danger" role="alert">
              {start.error.message}
            </p>
          )}
          <Button onClick={() => start.mutate()} isLoading={start.isPending}>
            Start assessment
          </Button>
        </Card>
      )}
      {result && <Results result={result} questions={questions} />}
      {!result && question && (
        <Card className="space-y-5 p-4 sm:p-7">
          <div className="flex flex-wrap justify-between gap-2 text-text-secondary">
            <span>
              Question {index + 1} of {questions.length}
            </span>
            <span>{answered} answered</span>
          </div>
          <nav className="flex flex-wrap gap-1.5" aria-label="Questions">
            {questions.map(({ id: key }, number) => (
              <Button
                key={key}
                size="sm"
                variant={index === number ? 'default' : 'secondary'}
                aria-current={index === number ? 'step' : undefined}
                aria-label={`Question ${number + 1}${answers[key] !== undefined && answers[key] !== '' ? ', answered' : ', unanswered'}`}
                onClick={() => setIndex(number)}
              >
                {number + 1}
                {answers[key] !== undefined && answers[key] !== '' && <Check size={12} />}
              </Button>
            ))}
          </nav>
          <fieldset className="space-y-3" disabled={expired || submit.isPending}>
            <legend className="sr-only">Question {index + 1}</legend>
            <Markdown text={normalizeLegacyMarkdown(question.prompt)} className="mb-4 text-base font-medium" />
            {question.type === 'mcq' ? (
              question.options.map((option, number) => (
                <label
                  key={option}
                  className="flex gap-3 rounded-control border border-border p-3 hover:bg-surface-subtle"
                >
                  <input
                    type="radio"
                    name={question.id}
                    checked={answers[question.id] === number}
                    onChange={() => setChanges({ ...answers, [question.id]: number })}
                  />
                  {option}
                </label>
              ))
            ) : (
              <textarea
                key={question.id}
                aria-label="Written answer"
                className="workspace-textarea min-h-40 w-full"
                maxLength={8000}
                value={String(answers[question.id] ?? '')}
                onChange={(e) => setChanges({ ...answers, [question.id]: e.target.value })}
              />
            )}
          </fieldset>
          {draftError && (
            <p role="status" className="text-danger">
              Your latest changes could not be saved automatically.
            </p>
          )}
          {expired && (
            <p role="status">Time is up. Submit the answers saved before the time limit.</p>
          )}
          {submit.error && (
            <p role="alert" className="text-danger">
              {submit.error.message}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={!index} onClick={() => setIndex(index - 1)}>
              <ArrowLeft size={16} />
              Previous
            </Button>
            <Button
              variant="secondary"
              disabled={index === questions.length - 1}
              onClick={() => setIndex(index + 1)}
            >
              Next
              <ArrowRight size={16} />
            </Button>
            <Button
              className="sm:ml-auto"
              isLoading={submit.isPending}
              onClick={() => {
                submit.reset();
                setConfirmSubmit(true);
              }}
            >
              Submit assessment
            </Button>
          </div>
        </Card>
      )}
      {confirmSubmit && (
        <ConfirmDialog
          title="Submit assessment?"
          description={
            questions.length - answered > 0
              ? `You still have ${questions.length - answered} unanswered question${questions.length - answered === 1 ? '' : 's'}. You cannot edit answers after submitting.`
              : 'Your answers will be graded right away and cannot be edited afterward.'
          }
          action="Submit assessment"
          variant="default"
          onClose={() => setConfirmSubmit(false)}
          onConfirm={() => {
            if (!submit.isPending) submit.mutate();
          }}
          pending={submit.isPending}
          error={submit.error?.message}
        />
      )}
    </div>
  );
}

function Results({
  result,
  questions,
}: {
  result: AssessmentResult;
  questions: PublicAssessmentQuestion[];
}) {
  const topics = new Map<string, { earned: number; maximum: number }>();
  for (const row of result.review ?? []) {
    const points = topics.get(row.topic) ?? { earned: 0, maximum: 0 };
    topics.set(row.topic, {
      earned: points.earned + row.earned,
      maximum: points.maximum + row.maximum,
    });
  }
  const rows = result.review ?? [];
  return (
    <>
      <Card className="space-y-4 p-5">
        <h2 className="text-2xl font-bold">{result.score_percent}%</h2>
        <p>
          {rows.reduce((sum, row) => sum + row.earned, 0)} of{' '}
          {rows.reduce((sum, row) => sum + row.maximum, 0)} marks
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {[...topics].map(([topic, points]) => (
            <li key={topic} className="rounded-control border border-border p-3">
              <strong>{topic}</strong>
              <span className="block text-text-muted">
                {points.earned}/{points.maximum} ·{' '}
                {points.earned === points.maximum ? 'Strength' : 'Review this topic'}
                {points.earned < points.maximum && (
                  <Link
                    className="mt-1 block font-semibold text-primary"
                    to={`/roadmaps?topic=${encodeURIComponent(topic)}`}
                  >
                    Plan a review of {topic}
                  </Link>
                )}
              </span>
            </li>
          ))}
        </ul>
        <Link className="inline-flex font-semibold text-primary" to="/roadmaps">
          Plan your next study topics
        </Link>
      </Card>
      <ol className="grid gap-3">
        {rows.map(
          ({ id, earned, maximum, feedback, aiGraded, correctOption, selectedOption }, index) => {
            const question = questions.find((item) => item.id === id);
            return (
              <li key={id}>
                <Card className="space-y-2 p-4">
                  <p className="text-sm text-text-muted">
                    {index + 1}. {earned}/{maximum} marks{aiGraded ? ' · AI-assisted feedback' : ''}
                  </p>
                  {question && <Markdown text={normalizeLegacyMarkdown(question.prompt)} className="font-semibold" />}
                  {correctOption !== undefined && question?.type === 'mcq' && (
                    <p className="text-sm font-semibold text-primary">
                      Correct answer: {question.options[correctOption]}
                    </p>
                  )}
                  {question?.type === 'mcq' && (
                    <p className="text-sm text-text-secondary">
                      {selectedOption === undefined
                        ? 'Unanswered'
                        : `Your choice: ${question.options[selectedOption]}`}
                    </p>
                  )}
                  <Markdown text={normalizeLegacyMarkdown(feedback)} />
                </Card>
              </li>
            );
          },
        )}
      </ol>
    </>
  );
}
