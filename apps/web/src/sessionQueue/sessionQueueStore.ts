import { CommandId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import { newMessageId, newThreadId, randomUUID } from "../lib/utils";
import {
  moveQueueItem,
  type QueueAfter,
  type QueueItem,
  type QueuePauseReason,
  type QueueTarget,
  removeQueueItem,
} from "./sessionQueue.logic";

const STORAGE_KEY = "t3fork:session-queue:v1";

interface SessionQueueState {
  readonly items: ReadonlyArray<QueueItem>;
  readonly paused: boolean;
}

const STATES: ReadonlyArray<unknown> = ["waiting", "starting", "started", "failed", "paused"];

function isRef(value: unknown): boolean {
  const ref = value as Record<string, unknown> | null | undefined;
  return typeof ref?.environmentId === "string" && typeof ref.threadId === "string";
}

function isQueueItem(value: unknown): value is QueueItem {
  const item = value as QueueItem | null | undefined;
  return (
    typeof item?.id === "string" &&
    typeof item.prompt === "string" &&
    STATES.includes(item.state) &&
    typeof item.commandId === "string" &&
    typeof item.messageId === "string" &&
    typeof item.newThreadId === "string" &&
    typeof item.attempt === "number" &&
    typeof item.forced === "boolean" &&
    (item.after?.kind === "previous" || (item.after?.kind === "thread" && isRef(item.after.ref))) &&
    ((item.target?.kind === "thread" && isRef(item.target.ref)) ||
      (item.target?.kind === "project" &&
        typeof item.target.environmentId === "string" &&
        typeof item.target.projectId === "string"))
  );
}

export const useSessionQueueStore = create<SessionQueueState>()(
  persist((): SessionQueueState => ({ items: [], paused: false }), {
    name: STORAGE_KEY,
    storage: createJSONStorage(() =>
      resolveStorage(typeof window === "undefined" ? null : window.localStorage),
    ),
    version: 1,
    merge: (persisted, current) => {
      const saved = persisted as Partial<Record<keyof SessionQueueState, unknown>> | undefined;
      if (!Array.isArray(saved?.items)) return current;
      return { items: saved.items.filter(isQueueItem), paused: saved.paused === true };
    },
  }),
);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY || event.storageArea !== window.localStorage) return;
    void useSessionQueueStore.persist.rehydrate();
  });
}

/** Reads the stored queue first, so a change here never writes back another window's old state. */
function update(change: (state: SessionQueueState) => Partial<SessionQueueState>): void {
  void useSessionQueueStore.persist.rehydrate();
  useSessionQueueStore.setState(change);
}

const updateItem = (id: string, change: (item: QueueItem) => QueueItem) =>
  update(({ items }) => ({ items: items.map((item) => (item.id === id ? change(item) : item)) }));

const newIds = () => ({
  commandId: CommandId.make(randomUUID()),
  messageId: newMessageId(),
  newThreadId: newThreadId(),
});

export function addQueueItem(input: {
  readonly prompt: string;
  readonly after: QueueAfter;
  readonly target: QueueTarget;
}): void {
  update(({ items }) => ({
    items: [
      ...items,
      {
        ...input,
        ...newIds(),
        id: randomUUID(),
        state: "waiting",
        attempt: 0,
        forced: false,
      },
    ],
  }));
}

export const removeItem = (id: string) =>
  update(({ items }) => ({ items: removeQueueItem(items, id) }));

export const moveItem = (id: string, step: 1 | -1) =>
  update(({ items }) => ({ items: moveQueueItem(items, id, step) }));

export const clearStarted = () =>
  update(({ items }) => ({
    items: items
      .filter((item) => item.state === "started")
      .reduce((left, item) => removeQueueItem(left, item.id), items),
  }));

export const setQueuePaused = (paused: boolean) => update(() => ({ paused }));

/** The user's own retry or start. Only a send the server refused gets new ids. */
export function rearmItem(id: string, options: { readonly force: boolean }): void {
  updateItem(id, (item) => {
    if (item.state === "starting" || item.state === "started") return item;
    return {
      ...item,
      ...(item.state === "failed" ? { ...newIds(), afterRunId: undefined } : {}),
      state: "waiting",
      attempt: item.attempt + 1,
      forced: item.forced || options.force,
      pauseReason: undefined,
      error: undefined,
    };
  });
}

export const pauseItem = (id: string, reason: QueuePauseReason) =>
  updateItem(id, (item) => ({ ...item, state: "paused", pauseReason: reason }));

export const markItemStarted = (id: string) =>
  updateItem(id, (item) => ({ ...item, state: "started" }));

export const markItemFailed = (id: string, error: string) =>
  updateItem(id, (item) => ({ ...item, state: "failed", error }));

/**
 * Records that `item` is about to be sent and returns it as stored. Null when the record did not
 * reach storage, or the item changed meanwhile: then nothing may be sent.
 */
export function claimItem(item: QueueItem, latestRunId: string | null): QueueItem | null {
  updateItem(item.id, (current) =>
    current.state === "waiting" && current.attempt === item.attempt
      ? {
          ...current,
          state: "starting",
          // A resend keeps the first value: the lost send may already be the latest run.
          afterRunId: current.afterRunId === undefined ? latestRunId : current.afterRunId,
        }
      : current,
  );
  void useSessionQueueStore.persist.rehydrate();
  const stored = useSessionQueueStore.getState().items.find(({ id }) => id === item.id);
  return stored?.state === "starting" &&
    stored.attempt === item.attempt &&
    stored.commandId === item.commandId
    ? stored
    : null;
}

/** A send cut off by a reload or crash may have reached the server, so only the user resends it. */
export const pauseInterruptedStarts = () =>
  update(({ items }) => ({
    items: items.map((item) =>
      item.state === "starting" ? { ...item, state: "paused", pauseReason: "unconfirmed" } : item,
    ),
  }));
