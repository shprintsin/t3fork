import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import { randomUUID } from "../lib/utils";

export interface Note {
  readonly id: string;
  readonly text: string;
  readonly updatedAt: string;
}

interface NotesState {
  readonly notes: readonly Note[];
  readonly open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  add: (text: string) => void;
  update: (id: string, text: string) => void;
  remove: (id: string) => void;
}

function isNoteList(value: unknown): value is Note[] {
  return (
    Array.isArray(value) &&
    value.every(
      (note: Partial<Note> | null) =>
        typeof note?.id === "string" &&
        typeof note.text === "string" &&
        typeof note.updatedAt === "string",
    )
  );
}

export const useNotesStore = create<NotesState>()(
  persist(
    (set) => ({
      notes: [],
      open: false,
      setOpen: (open) => set({ open }),
      toggle: () => set((state) => ({ open: !state.open })),
      add: (text) =>
        set((state) => ({
          notes: [{ id: randomUUID(), text, updatedAt: new Date().toISOString() }, ...state.notes],
        })),
      update: (id, text) =>
        set((state) => ({
          notes: state.notes.map((note) =>
            note.id === id ? { ...note, text, updatedAt: new Date().toISOString() } : note,
          ),
        })),
      remove: (id) => set((state) => ({ notes: state.notes.filter((note) => note.id !== id) })),
    }),
    {
      name: "t3fork:notes:v1",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window === "undefined" ? null : window.localStorage),
      ),
      version: 1,
      partialize: ({ notes }) => ({ notes }),
      merge: (persisted, current) => {
        const notes = (persisted as { notes?: unknown } | undefined)?.notes;
        return isNoteList(notes) ? { ...current, notes } : current;
      },
    },
  ),
);
