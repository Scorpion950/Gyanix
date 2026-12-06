import { Combobox } from '@/components/ui/ValuePicker.tsx';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { Button } from '@/components/ui/Button.tsx';

type Lecture = {
  id: string;
  folder_id: string | null;
  custom_title: string | null;
  video: { title: string };
};

export function LectureOrdering({
  pathId,
  items,
  folders,
}: {
  pathId: string;
  items: Lecture[];
  folders: { id: string; title: string }[];
}) {
  const cache = useQueryClient();
  const [folder, setFolder] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [destination, setDestination] = useState('');
  const [dragged, setDragged] = useState<string | null>(null);
  const collections = useQuery({
    queryKey: ['own-collections'],
    queryFn: ({ signal }) =>
      apiRequest<{ paths: { id: string; title: string }[] }>('/learning-paths?public=false', {
        signal,
      }),
  });
  const list = items.filter((item) => item.folder_id === folder);
  const refresh = () =>
    Promise.all([
      cache.invalidateQueries({ queryKey: ['path-details'] }),
      cache.invalidateQueries({ queryKey: ['learning-paths'] }),
    ]);
  const reorder = useMutation({
    mutationFn: (order: string[]) =>
      apiRequest(`/learning-paths/${pathId}/order`, {
        method: 'PUT',
        body: JSON.stringify({ items: order, folder }),
      }),
    onSuccess: refresh,
  });
  const move = useMutation({
    mutationFn: () =>
      apiRequest(`/learning-paths/items/${picked}/move`, {
        method: 'POST',
        body: JSON.stringify({
          target: destination.startsWith('folder:') ? pathId : destination,
          folder: destination.startsWith('folder:') ? destination.slice(7) || null : null,
        }),
      }),
    onSuccess: async () => {
      setPicked(null);
      setDestination('');
      await refresh();
    },
  });
  const busy = reorder.isPending || move.isPending;
  function changeOrder(from: string, index: number) {
    const order = list.map((item) => item.id).filter((id) => id !== from);
    order.splice(index, 0, from);
    reorder.mutate(order);
  }
  return (
    <div className="space-y-3">
      <label className="grid gap-1">
        Section{' '}
        <Combobox
          value={folder ?? ''}
          onValueChange={(value) => {
            setFolder(value || null);
            setPicked(null);
            setDestination('');
          }}
          searchLabel="Find a section"
          emptyMessage="No sections available"
          noMatchesMessage="No matching sections"
          options={[
            { value: '', label: 'Collection root' },
            ...folders.map((option) => ({ value: option.id, label: option.title })),
          ]}
        />
      </label>
      <ol className="max-h-64 divide-y divide-border overflow-auto rounded-control border border-border">
        {list.map((item, index) => {
          const title = item.custom_title || item.video.title;
          return (
            <li
              key={item.id}
              className="flex min-h-11 items-center gap-1 px-2"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged && dragged !== item.id && !busy) changeOrder(dragged, index);
                setDragged(null);
              }}
            >
              <span
                draggable={!busy}
                onDragStart={(event) => {
                  setDragged(item.id);
                  event.dataTransfer.setData('text/plain', item.id);
                }}
                onDragEnd={() => setDragged(null)}
                aria-hidden="true"
                className="hidden shrink-0 cursor-grab text-text-muted sm:inline"
              >
                <GripVertical size={16} />
              </span>
              <button
                type="button"
                onClick={() => setPicked(item.id)}
                aria-pressed={picked === item.id}
                className="min-w-0 flex-1 truncate py-2 text-left hover:text-primary"
                title={title}
              >
                {title}
              </button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="px-2"
                disabled={busy || !index}
                aria-label={`Move ${title} up`}
                onClick={() => changeOrder(item.id, index - 1)}
              >
                <ArrowUp size={15} />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="px-2"
                disabled={busy || index === list.length - 1}
                aria-label={`Move ${title} down`}
                onClick={() => changeOrder(item.id, index + 1)}
              >
                <ArrowDown size={15} />
              </Button>
            </li>
          );
        })}
      </ol>
      {!list.length && <p>No lectures in this section.</p>}
      {picked && (
        <div className="grid gap-2">
          <label className="grid gap-1">
            Move selected lecture to
            <Combobox
              value={destination}
              onValueChange={setDestination}
              searchLabel="Find a destination"
              emptyMessage="No destinations available"
              noMatchesMessage="No matching destinations"
              options={[
                { value: '', label: 'Select destination' },
                ...(folder ? [{ value: 'folder:', label: 'Collection root' }] : []),
                ...folders
                  .filter((option) => option.id !== folder)
                  .map((option) => ({ value: `folder:${option.id}`, label: option.title })),
                ...(collections.data?.paths
                  .filter((option) => option.id !== pathId)
                  .map((option) => ({ value: option.id, label: option.title })) ?? []),
              ]}
            />
          </label>
          <Button
            type="button"
            className="justify-self-start"
            variant="secondary"
            disabled={!destination || busy}
            onClick={() => move.mutate()}
          >
            Move lecture
          </Button>
        </div>
      )}
      {(reorder.error || move.error) && (
        <p role="alert" className="text-danger">
          {reorder.error?.message || move.error?.message}
        </p>
      )}
    </div>
  );
}
