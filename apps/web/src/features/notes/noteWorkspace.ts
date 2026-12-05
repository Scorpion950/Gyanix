import { create } from 'zustand';
import { useAuthStore } from '@/stores/authStore.ts';

export type NoteDraft = {
  title: string;
  body: string;
  important: boolean;
  pinned: boolean;
  collectionId: string | null;
  pathId: string | null;
  roadmapId: string | null;
};

type NoteWorkspace = {
  selected: string | null;
  drafts: Record<string, NoteDraft>;
};

export const useNoteWorkspace = create<NoteWorkspace>(() => ({ selected: null, drafts: {} }));

useAuthStore.subscribe((state, previous) => {
  if (state.session?.user.id !== previous.session?.user.id) {
    useNoteWorkspace.setState({ selected: null, drafts: {} });
  }
});

export function setNoteDraft(id: string, draft: NoteDraft) {
  useNoteWorkspace.setState((state) => ({ drafts: { ...state.drafts, [id]: draft } }));
}

export function clearNoteDraft(id: string, selected: string | null = id) {
  useNoteWorkspace.setState((state) => {
    const drafts = { ...state.drafts };
    delete drafts[id];
    return { drafts, selected };
  });
}
