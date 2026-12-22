import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import {
  isBoardWindow,
  isScreenWindow,
  workspaceLayoutStorageKey,
} from "../workspace/workspaceWindows";

const PREFERENCES_KEY = "t3fork:board:v1";
const OPEN_KEY = workspaceLayoutStorageKey(
  isScreenWindow ? "t3fork:screen:board-open" : "t3fork:board-open",
);

function readOpen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const stored = window.sessionStorage.getItem(OPEN_KEY);
    return stored === null ? isBoardWindow : stored === "1";
  } catch {
    return isBoardWindow;
  }
}

interface BoardState {
  /** Whether this window shows the board. */
  readonly open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** A card is being dragged onto a window, so the board steps aside. */
  readonly dragging: boolean;
  readonly groupByProject: boolean;
  setGroupByProject: (grouped: boolean) => void;
  /** The key of the one project group shown, or null for all. */
  readonly projectKey: string | null;
  setProjectKey: (key: string | null) => void;
  /** Unsent follow-ups by thread key; a card keeps its text when it changes column. */
  readonly drafts: Readonly<Record<string, string>>;
  setDraft: (threadKey: string, text: string | null) => void;
}

export const useBoardStore = create<BoardState>()(
  persist(
    (set, get) => ({
      open: readOpen(),
      setOpen: (open) => {
        try {
          window.sessionStorage.setItem(OPEN_KEY, open ? "1" : "0");
        } catch {
          // Without sessionStorage a reload closes the board.
        }
        set({ open });
      },
      toggle: () => get().setOpen(!get().open),
      dragging: false,
      groupByProject: false,
      setGroupByProject: (groupByProject) => set({ groupByProject }),
      projectKey: null,
      setProjectKey: (projectKey) => set({ projectKey }),
      drafts: {},
      setDraft: (threadKey, text) =>
        set((state) => {
          const { [threadKey]: _, ...rest } = state.drafts;
          return { drafts: text === null ? rest : { ...rest, [threadKey]: text } };
        }),
    }),
    {
      name: PREFERENCES_KEY,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window === "undefined" ? null : window.localStorage),
      ),
      version: 1,
      partialize: ({ groupByProject, projectKey }) => ({ groupByProject, projectKey }),
      merge: (persisted, current) => {
        const { groupByProject, projectKey } = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          groupByProject: groupByProject === true,
          projectKey: typeof projectKey === "string" ? projectKey : null,
        };
      },
    },
  ),
);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== PREFERENCES_KEY || event.storageArea !== window.localStorage) return;
    void useBoardStore.persist.rehydrate();
  });
}
