import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg } from "gt-react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { createDeferredStorage } from "../lib/storage";

export const SESSION_STAGES = {
  planning: msg("Planning"),
  doing: msg("Doing"),
  review: msg("Review"),
  blocked: msg("Blocked"),
  done: msg("Done"),
} as const;
export type SessionStage = keyof typeof SESSION_STAGES;

export interface SessionMeta {
  readonly stage: SessionStage | null;
  readonly note: string;
}

type SessionMetaEntries = Readonly<Record<string, SessionMeta>>;

interface SessionMetaState {
  readonly entries: SessionMetaEntries;
  setStage: (ref: ScopedThreadRef, stage: SessionStage | null) => void;
  setNote: (ref: ScopedThreadRef, note: string) => void;
}

const STORAGE_KEY = "t3fork:session-meta:v1";
const EMPTY: SessionMeta = { stage: null, note: "" };

function withEntry(
  entries: SessionMetaEntries,
  ref: ScopedThreadRef,
  change: Partial<SessionMeta>,
): SessionMetaEntries {
  const key = scopedThreadKey(ref);
  const { [key]: previous = EMPTY, ...others } = entries;
  const next = { ...previous, ...change };
  return next.stage === null && next.note.trim() === "" ? others : { ...others, [key]: next };
}

function validEntries(value: unknown): SessionMetaEntries {
  if (typeof value !== "object" || value === null) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, Partial<SessionMeta> | null>).flatMap(([key, entry]) => {
      const stage =
        typeof entry?.stage === "string" && Object.hasOwn(SESSION_STAGES, entry.stage)
          ? entry.stage
          : null;
      const note = typeof entry?.note === "string" ? entry.note : "";
      return stage === null && note.trim() === "" ? [] : [[key, { stage, note }]];
    }),
  );
}

const deferredStorage = createDeferredStorage<string>(
  typeof window === "undefined" ? null : window.localStorage,
  (text) => text,
);

export const useSessionMetaStore = create<SessionMetaState>()(
  persist(
    (set) => ({
      entries: {},
      setStage: (ref, stage) =>
        set((state) => ({ entries: withEntry(state.entries, ref, { stage }) })),
      setNote: (ref, note) =>
        set((state) => ({ entries: withEntry(state.entries, ref, { note }) })),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => deferredStorage),
      version: 1,
      partialize: ({ entries }) => ({ entries }),
      merge: (persisted, current) => ({
        ...current,
        entries: validEntries((persisted as { entries?: unknown } | undefined)?.entries),
      }),
    },
  ),
);

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => deferredStorage.flush());
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY || event.storageArea !== window.localStorage) return;
    // Text still waiting to be saved here is newer than what the other window wrote.
    deferredStorage.flush();
    void useSessionMetaStore.persist.rehydrate();
  });
}

export function useSessionMeta(ref: ScopedThreadRef): SessionMeta {
  return useSessionMetaStore((state) => state.entries[scopedThreadKey(ref)] ?? EMPTY);
}
