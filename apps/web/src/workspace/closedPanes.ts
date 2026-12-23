import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import { randomUUID } from "../lib/utils";
import { isIdList, isNode, isTab } from "./layoutGuards";
import type { ClosedWindow } from "./workspaceLayout";
import { isScreenWindow, workspaceLayoutStorageKey } from "./workspaceWindows";

const MAX_CLOSED = 20;

export type ClosedPaneEntry = ClosedWindow & {
  readonly id: string;
  /** Orders these against the closed panel tabs, which the same shortcut reopens. */
  readonly closedAt: number;
};

interface ClosedPanesState {
  /** Most recent first. */
  readonly entries: readonly ClosedPaneEntry[];
  remember: (closed: ClosedWindow | null) => void;
  remove: (id: string) => void;
}

function isEntry(value: unknown): value is ClosedPaneEntry {
  const entry = value as ClosedPaneEntry | null;
  if (typeof entry?.id !== "string" || typeof entry.closedAt !== "number") return false;
  if (entry.kind === "screen") return isTab(entry.tab) && typeof entry.index === "number";
  return (
    entry.kind === "pane" &&
    isNode(entry.pane) &&
    typeof entry.pinned === "boolean" &&
    typeof entry.tabId === "string" &&
    isIdList(entry.beside) &&
    ["left", "right", "up", "down"].includes(entry.side) &&
    typeof entry.ratio === "number"
  );
}

/** Panes and screens closed in this app window, for "Reopen closed". */
export const useClosedPanes = create<ClosedPanesState>()(
  persist(
    (set) => ({
      entries: [],
      remember: (closed) => {
        if (closed === null) return;
        set((state) => ({
          entries: [{ ...closed, id: randomUUID(), closedAt: Date.now() }, ...state.entries].slice(
            0,
            MAX_CLOSED,
          ),
        }));
      },
      remove: (id) =>
        set((state) => ({ entries: state.entries.filter((entry) => entry.id !== id) })),
    }),
    {
      // A browser copies sessionStorage into windows it opens, so each kind of window has its key.
      name: workspaceLayoutStorageKey(isScreenWindow ? "panes:screen:closed" : "panes:closed"),
      storage: createJSONStorage(() =>
        resolveStorage(typeof window === "undefined" ? null : window.sessionStorage),
      ),
      version: 1,
      partialize: ({ entries }) => ({ entries }),
      merge: (persisted, current) => {
        const entries = (persisted as { entries?: unknown } | undefined)?.entries;
        return Array.isArray(entries) ? { ...current, entries: entries.filter(isEntry) } : current;
      },
    },
  ),
);
