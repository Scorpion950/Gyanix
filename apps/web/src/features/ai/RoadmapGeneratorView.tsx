import { Combobox, Select } from '@/components/ui/ValuePicker.tsx';
import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, Plus, Trash2, Video } from 'lucide-react';
import {
  normalizeLegacyMarkdown,
  roadmapLanguages,
  type GenerateRoadmapInput,
} from '@gyanix/shared';
import { apiRequest } from '@/lib/api.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Markdown } from '@/components/ui/Markdown.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { formatDuration } from '@/lib/utils.ts';
import { toast } from 'sonner';

type Stage = {
  stageNumber: number;
  title: string;
  topics: string[];
  hours?: number;
  milestone?: string;
  exercise?: string;
  assessment?: string;
};
type Roadmap = {
  id: string;
  topic: string;
  target_role: string | null;
  prerequisites: string[];
  stages: Stage[];
  suggested_projects: { title: string; description: string }[];
  completed_stages: number[];
  preferences?: GenerateRoadmapInput;
  learning_path_id?: string | null;
};
type VideoResult = {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationSeconds: number;
};

export function RoadmapGeneratorView() {
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [defaults, setDefaults] = useState<GenerateRoadmapInput | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const [showGenerator, setShowGenerator] = useState<boolean>();
  const all = useQuery({
    queryKey: ['roadmaps'],
    queryFn: ({ signal }) => apiRequest<Roadmap[]>('/ai/roadmaps', { signal }),
  });
  const [toDelete, setToDelete] = useState<Roadmap | null>(null);
  const deleting = useRef(false);
  const activeId = params.get('id');
  const roadmap = all.data?.find((entry) => entry.id === activeId) ?? all.data?.[0];
  const create = useMutation({
    mutationFn: (input: GenerateRoadmapInput) =>
      apiRequest<Roadmap>('/ai/roadmap', { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: async (data) => {
      await cache.cancelQueries({ queryKey: ['roadmaps'] });
      cache.setQueryData<Roadmap[]>(['roadmaps'], (known = []) => [data, ...known]);
      setParams({ id: data.id });
      setShowGenerator(false);
      void cache.invalidateQueries({ queryKey: ['overview-roadmaps'] });
    },
  });
  const generatorExpanded = showGenerator ?? !roadmap;

  const remove = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ id: string }>(`/ai/roadmaps/${id}`, { method: 'DELETE' }),
    onSuccess: async ({ id }) => {
      await cache.cancelQueries({ queryKey: ['roadmaps'] });
      const remaining = cache.setQueryData<Roadmap[]>(['roadmaps'], (list = []) =>
        list.filter((item) => item.id !== id),
      );
      if (roadmap?.id === id)
        setParams(remaining?.[0] ? { id: remaining[0].id } : {}, { replace: true });
      cache.removeQueries({ queryKey: ['roadmap-videos', id] });
      cache.setQueriesData<Roadmap[]>({ queryKey: ['overview-roadmaps'] }, (list) =>
        list?.filter((item) => item.id !== id),
      );
      void cache.invalidateQueries({ queryKey: ['overview-roadmaps'] });
      setToDelete(null);
      toast.success('Roadmap deleted.');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to delete roadmap.');
    },
    onSettled: () => {
      deleting.current = false;
    },
  });

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (create.isPending) return;
    const input = new FormData(event.currentTarget);
    const language = String(input.get('language') || '')
      .trim()
      .toLowerCase();
    create.mutate({
      topic: String(input.get('subject')).trim(),
      targetRole: String(input.get('goal')).trim(),
      currentSkillLevel: String(input.get('level')) as GenerateRoadmapInput['currentSkillLevel'],
      weeklyHours: Number(input.get('hours')),
      targetWeeks: Number(input.get('weeks')),
      outputLanguage: String(input.get('outputLanguage')) as GenerateRoadmapInput['outputLanguage'],
      ...(language && { language }),
    });
  }
  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>AI Roadmaps</h1>
          <p>Plan what to study next, find lectures, and track milestones.</p>
        </div>
      </header>
      <div className="grid min-w-0 items-start gap-4 md:grid-cols-[minmax(16rem,.62fr)_minmax(0,1.38fr)]">
        <div className="min-w-0 space-y-4">
          <Card className="p-4 sm:p-5">
            <h2 className="md:mb-3">
              <span className="hidden text-lg font-semibold md:block">Generate a roadmap</span>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 rounded-control text-start text-base font-semibold md:hidden"
                aria-expanded={generatorExpanded}
                aria-controls="roadmap-generator"
                onClick={() => setShowGenerator(!generatorExpanded)}
              >
                Generate a roadmap
                <ChevronDown size={18} className={generatorExpanded ? 'rotate-180' : undefined} />
              </button>
            </h2>
            <form
              id="roadmap-generator"
              key={formVersion}
              className={generatorExpanded ? 'mt-3 space-y-3 md:mt-0' : 'hidden space-y-3 md:block'}
              onSubmit={generate}
            >
              <label className="grid gap-1">
                Subject
                <Input
                  name="subject"
                  defaultValue={defaults?.topic ?? params.get('topic')?.slice(0, 120) ?? ''}
                  minLength={2}
                  maxLength={120}
                  required
                  placeholder="e.g. Linear algebra"
                />
              </label>
              <label className="grid gap-1">
                Goal
                <Input
                  name="goal"
                  maxLength={100}
                  defaultValue={defaults?.targetRole}
                  placeholder="Optional"
                />
              </label>
              <label className="grid gap-1">
                Experience
                <Select
                  name="level"
                  defaultValue={defaults?.currentSkillLevel ?? 'beginner'}
                  options={[
                    { value: 'absolute_beginner', label: 'New to the subject' },
                    { value: 'beginner', label: 'Beginner' },
                    { value: 'intermediate', label: 'Intermediate' },
                    { value: 'advanced', label: 'Advanced' },
                    { value: 'expert', label: 'Expert' },
                  ]}
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1">
                  Hours per week
                  <Input
                    type="number"
                    name="hours"
                    min={1}
                    max={80}
                    defaultValue={defaults?.weeklyHours ?? 5}
                    required
                  />
                </label>
                <label className="grid gap-1">
                  Target weeks
                  <Input
                    type="number"
                    name="weeks"
                    min={1}
                    max={104}
                    defaultValue={defaults?.targetWeeks ?? 8}
                    required
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
                <label className="grid gap-1">
                  Roadmap language
                  <Select
                    name="outputLanguage"
                    defaultValue={defaults?.outputLanguage ?? 'en'}
                    options={Object.entries(roadmapLanguages).map(([code, label]) => ({
                      value: code,
                      label: label,
                    }))}
                  />
                </label>
                <label className="grid gap-1">
                  Lecture language
                  <Select
                    name="language"
                    defaultValue={defaults?.language ?? ''}
                    options={[
                      { value: '', label: 'Any language' },
                      ...Object.entries(roadmapLanguages).map(([code, label]) => ({
                        value: code,
                        label: label,
                      })),
                    ]}
                  />
                </label>
              </div>
              {create.error && (
                <p className="text-danger" role="alert">
                  {create.error.message}
                </p>
              )}
              <Button type="submit" isLoading={create.isPending}>
                Generate roadmap
              </Button>
            </form>
          </Card>
          <Card className="space-y-2 p-4">
            <h2 className="font-bold">Saved roadmaps</h2>
            {all.isPending && <p role="status">Loading roadmaps…</p>}
            {all.error && (
              <p className="text-danger" role="alert">
                {all.error.message}
              </p>
            )}
            {all.isSuccess && !all.data.length && (
              <p className="text-text-muted">Your saved roadmaps appear here.</p>
            )}
            {all.data?.map((row) => (
              <div key={row.id} className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  aria-pressed={roadmap?.id === row.id}
                  className="workspace-list-row min-w-0 [overflow-wrap:anywhere]"
                  onClick={() => setParams({ id: row.id })}
                >
                  {row.topic}
                </button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="shrink-0 text-text-secondary hover:text-danger"
                  aria-label={'Delete ' + row.topic}
                  onClick={() => {
                    remove.reset();
                    setToDelete(row);
                  }}
                >
                  <Trash2 size={16} />
                </Button>
              </div>
            ))}
          </Card>
        </div>
        {roadmap ? (
          <RoadmapDetail
            key={roadmap.id}
            roadmap={roadmap}
            onRegenerate={() => {
              setShowGenerator(true);
              setDefaults(
                roadmap.preferences ?? {
                  topic: roadmap.topic,
                  targetRole: roadmap.target_role || '',
                  currentSkillLevel: 'beginner',
                  weeklyHours: 5,
                  targetWeeks: 8,
                },
              );
              setFormVersion((version) => version + 1);
              window.requestAnimationFrame(() =>
                document.querySelector<HTMLInputElement>('input[name="subject"]')?.focus(),
              );
            }}
          />
        ) : (
          <Card className="min-w-0 p-6 text-text-secondary" role="status">
            {all.isPending
              ? 'Loading roadmap plan…'
              : create.isPending
                ? 'Generating your roadmap…'
                : 'Generate a roadmap to start planning.'}
          </Card>
        )}
      </div>
      {toDelete && (
        <ConfirmDialog
          title={`Delete “${toDelete.topic}”?`}
          description="The roadmap and its milestone progress will be removed. Collections and notes you created will be kept."
          action="Delete roadmap"
          onClose={() => setToDelete(null)}
          onConfirm={() => {
            if (deleting.current) return;
            deleting.current = true;
            remove.mutate(toDelete.id);
          }}
          pending={remove.isPending}
          error={remove.error?.message}
        />
      )}
    </div>
  );
}

function RoadmapDetail({ roadmap, onRegenerate }: { roadmap: Roadmap; onRegenerate: () => void }) {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(roadmap.topic);
  const endpoint = `/ai/roadmaps/${roadmap.id}`;
  const done = roadmap.completed_stages ?? [];
  const [openPhases, setOpenPhases] = useState(() => {
    const first = roadmap.stages.find((stage) => !done.includes(stage.stageNumber));
    return new Set(first ? [first.stageNumber] : []);
  });
  function togglePhase(number: number) {
    setOpenPhases((current) => {
      const next = new Set(current);
      if (next.has(number)) next.delete(number);
      else next.add(number);
      return next;
    });
  }
  const update = useMutation({
    mutationFn: (input: { topic?: string; completed?: number[] }) =>
      apiRequest<Roadmap>(endpoint, { method: 'PATCH', body: JSON.stringify(input) }),
    onSuccess: (data) => {
      cache.setQueryData<Roadmap[]>(['roadmaps'], (list = []) =>
        list.map((entry) => (entry.id === data.id ? data : entry)),
      );
      setEditing(false);
      void cache.invalidateQueries({ queryKey: ['overview-roadmaps'] });
    },
  });
  const createCollection = useMutation({
    mutationFn: () => apiRequest<{ id: string }>(`${endpoint}/approve`, { method: 'POST' }),
    onSuccess: ({ id }) => {
      void cache.invalidateQueries({ queryKey: ['roadmaps'] });
      navigate(`/learning/paths/${id}`);
    },
  });

  return (
    <section className="min-w-0 space-y-4" aria-label="Roadmap plan">
      <Card className="space-y-3 p-4 sm:p-6">
        {editing ? (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              update.mutate({ topic: name.trim() });
            }}
          >
            <Input
              aria-label="Roadmap title"
              value={name}
              minLength={2}
              maxLength={120}
              required
              onChange={(event) => setName(event.target.value)}
            />
            <Button type="submit" isLoading={update.isPending}>
              Save title
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </form>
        ) : (
          <h2 className="break-words text-2xl font-bold">{roadmap.topic}</h2>
        )}
        {roadmap.target_role && <p>{roadmap.target_role}</p>}
        <p className="text-sm text-text-muted">
          {done.length} of {roadmap.stages.length} milestones complete
        </p>
        <progress
          className="workspace-progress h-2 w-full"
          value={done.length}
          max={roadmap.stages.length || 1}
          aria-label="Roadmap progress"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setName(roadmap.topic);
              setEditing(true);
            }}
          >
            Rename
          </Button>
          <Button size="sm" variant="secondary" onClick={onRegenerate}>
            Regenerate from these settings
          </Button>
          <Button
            size="sm"
            variant="secondary"
            isLoading={createCollection.isPending}
            onClick={() => createCollection.mutate()}
          >
            {roadmap.learning_path_id ? 'Open collection' : 'Create learning collection'}
          </Button>
        </div>
        {(update.error || createCollection.error) && (
          <p className="text-danger" role="alert">
            {update.error?.message || createCollection.error?.message}
          </p>
        )}
        {roadmap.prerequisites.length > 0 && (
          <div>
            <h3 className="font-semibold">Prerequisites</h3>
            <ul className="list-disc pl-5 text-text-secondary">
              {roadmap.prerequisites.map((topic, index) => (
                <li key={index}>
                  <Markdown text={normalizeLegacyMarkdown(topic)} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      {roadmap.stages.map((phase) => {
        const completed = done.includes(phase.stageNumber);
        const expanded = openPhases.has(phase.stageNumber);
        const panel = 'phase-' + roadmap.id + '-' + phase.stageNumber;
        return (
          <Card key={phase.stageNumber} className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5">
              <h3 className="min-w-[min(100%,14rem)] flex-1">
                <button
                  type="button"
                  className="roadmap-phase-trigger"
                  aria-expanded={expanded}
                  aria-controls={panel}
                  onClick={() => togglePhase(phase.stageNumber)}
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-text-muted">
                      Phase {phase.stageNumber}
                      {phase.hours ? ` · ${phase.hours} hours` : ''}
                    </span>
                    <span className="block break-words text-base font-semibold">{phase.title}</span>
                  </span>
                  <ChevronDown
                    size={18}
                    className={expanded ? 'shrink-0 rotate-180' : 'shrink-0'}
                  />
                </button>
              </h3>
              <Button
                size="sm"
                variant="secondary"
                disabled={update.isPending}
                aria-pressed={completed}
                aria-label={`Mark phase ${phase.stageNumber} complete`}
                onClick={() =>
                  update.mutate({
                    completed: completed
                      ? done.filter((num) => num !== phase.stageNumber)
                      : [...done, phase.stageNumber],
                  })
                }
              >
                <Check size={16} /> {completed ? 'Complete' : 'Mark complete'}
              </Button>
            </div>
            <div id={panel} hidden={!expanded}>
              {expanded && (
                <div className="space-y-4 border-t border-border p-4 sm:p-5">
                  <h4 className="font-semibold">Topics</h4>
                  <ul className="list-disc space-y-1 pl-5 text-text-secondary">
                    {phase.topics.map((topic, index) => (
                      <li key={index}>
                        <Markdown text={normalizeLegacyMarkdown(topic)} />
                      </li>
                    ))}
                  </ul>
                  <dl className="grid gap-2 text-sm">
                    {(
                      [
                        ['Milestone', phase.milestone],
                        ['Exercise', phase.exercise],
                        ['Assessment idea', phase.assessment],
                      ] as const
                    ).map(
                      ([label, value]) =>
                        value && (
                          <div key={label}>
                            <dt className="font-semibold">{label}</dt>
                            <dd className="text-text-secondary">
                              <Markdown text={normalizeLegacyMarkdown(value)} />
                            </dd>
                          </div>
                        ),
                    )}
                  </dl>
                  <Recommendations
                    roadmapId={roadmap.id}
                    defaultPath={roadmap.learning_path_id}
                    phase={phase.stageNumber}
                  />
                </div>
              )}
            </div>
          </Card>
        );
      })}
      {roadmap.suggested_projects.length > 0 && (
        <Card className="space-y-3 p-5">
          <h3 className="font-bold">Suggested projects</h3>
          <ul className="space-y-2">
            {roadmap.suggested_projects.map((project, index) => (
              <li key={index}>
                <strong>{project.title}</strong>
                <Markdown
                  text={normalizeLegacyMarkdown(project.description)}
                  className="text-text-secondary"
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

function Recommendations({
  roadmapId,
  phase,
  defaultPath,
}: {
  roadmapId: string;
  phase: number;
  defaultPath?: string | null | undefined;
}) {
  const [show, setShow] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const cache = useQueryClient();
  const [target, setTarget] = useState(defaultPath ?? '');
  const videos = useQuery({
    queryKey: ['roadmap-videos', roadmapId, phase],
    enabled: show,
    retry: false,
    staleTime: 900_000,
    queryFn: ({ signal }) =>
      apiRequest<VideoResult[]>(`/ai/roadmaps/${roadmapId}/stages/${phase}/videos`, { signal }),
  });
  const paths = useQuery({
    queryKey: ['own-collections'],
    enabled: show,
    queryFn: ({ signal }) =>
      apiRequest<{ paths: { id: string; title: string }[] }>('/learning-paths?public=false', {
        signal,
      }),
  });
  const add = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ id: string }>(`/learning-paths/${target}/lectures`, {
        method: 'POST',
        body: JSON.stringify({ youtubeUrl: 'https://youtu.be/' + id }),
      }),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ['overview-paths'] });
      void cache.invalidateQueries({ queryKey: ['own-collections'] });
      void cache.invalidateQueries({ queryKey: ['learning-paths'] });
      void cache.invalidateQueries({ queryKey: ['path-details', target] });
    },
  });
  return (
    <div className="space-y-3 border-t border-border pt-3">
      <Button size="sm" variant="secondary" aria-expanded={show} onClick={() => setShow(!show)}>
        <Video size={16} />
        {show ? 'Hide lectures' : 'Find recommended lectures'}
      </Button>
      {show && (
        <>
          {videos.isPending && <p role="status">Searching YouTube…</p>}
          {(videos.error || add.error || paths.error) && (
            <p role="alert" className="text-danger">
              {videos.error?.message || add.error?.message || paths.error?.message}
            </p>
          )}
          {videos.isSuccess && !videos.data.length && (
            <p className="text-text-muted">No suitable embeddable lectures were found.</p>
          )}
          {!!paths.data?.paths.length && (
            <label className="grid max-w-sm gap-1">
              Add to collection
              <Combobox
                value={target}
                onValueChange={setTarget}
                searchLabel="Find a collection"
                emptyMessage="No collections available"
                noMatchesMessage="No matching collections"
                loading={paths.isLoading}
                loadError={paths.isError}
                options={[
                  { value: '', label: 'Select a collection' },
                  ...paths.data.paths.map((path) => ({ value: path.id, label: path.title })),
                ]}
              />
            </label>
          )}
          {paths.isSuccess && !paths.data.paths.length && (
            <Link className="text-primary" to="/learning">
              Create a collection to save lectures
            </Link>
          )}
          {add.isSuccess && (
            <p role="status" className="text-success">
              Lecture added to your collection.
            </p>
          )}
          <ul className="divide-y divide-border">
            {videos.data?.slice(0, showAll ? undefined : 3).map((video) => (
              <li key={video.youtubeVideoId} className="flex flex-wrap items-center gap-2 py-2">
                <a
                  className="flex min-w-0 flex-1 items-center gap-2 hover:text-primary"
                  href={`https://www.youtube.com/watch?v=${video.youtubeVideoId}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <img
                    className="aspect-video w-20 shrink-0 rounded object-cover"
                    src={video.thumbnailUrl}
                    alt=""
                    loading="lazy"
                  />
                  <span className="min-w-0 break-words">
                    <strong>{video.title}</strong>
                    <small className="block text-text-muted">
                      {video.channelTitle} · {formatDuration(video.durationSeconds)}
                    </small>
                  </span>
                </a>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!target || add.isPending}
                  onClick={() => add.mutate(video.youtubeVideoId)}
                >
                  <Plus size={15} />
                  Add
                </Button>
              </li>
            ))}
          </ul>
          {(videos.data?.length ?? 0) > 3 && (
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={showAll}
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? 'Show fewer lectures' : 'View all lectures'}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
