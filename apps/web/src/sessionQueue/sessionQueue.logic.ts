import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

export type QueueItemState = "waiting" | "starting" | "started" | "failed" | "paused";

export type QueuePauseReason = "failed" | "stopped" | "limited" | "unconfirmed";

export type QueueWaitReason =
  | "all-paused"
  | "no-previous"
  | "previous-waiting"
  | "previous-stuck"
  | "offline"
  | "missing"
  | "not-run"
  | "working"
  | "needs-user"
  | "target-offline"
  | "target-missing"
  | "target-busy";

export type QueueAfter =
  | { readonly kind: "previous" }
  | {
      readonly kind: "thread";
      readonly ref: ScopedThreadRef;
      readonly title: string;
      /** A run that was already the latest before the awaited one was sent. */
      readonly afterRunId?: string | null;
    };

export type QueueTarget =
  | { readonly kind: "thread"; readonly ref: ScopedThreadRef; readonly title: string }
  | {
      readonly kind: "project";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly title: string;
    };

export interface QueueItem {
  readonly id: string;
  readonly prompt: string;
  readonly after: QueueAfter;
  readonly target: QueueTarget;
  readonly state: QueueItemState;
  /** Sent with the command, so the server answers a repeat from its receipt instead of running it. */
  readonly commandId: CommandId;
  readonly messageId: MessageId;
  readonly newThreadId: ThreadId;
  /** Counts the user's own starts and retries; the runner sends each attempt once. */
  readonly attempt: number;
  /** The user asked to start it whatever the session before it did. */
  readonly forced: boolean;
  readonly pauseReason?: QueuePauseReason | undefined;
  readonly error?: string | undefined;
  /** The target's latest run just before the send; the item's own run is a later one. */
  readonly afterRunId?: string | null | undefined;
}

export type QueueDecision =
  | { readonly type: "start"; readonly runId: string | null }
  | { readonly type: "wait"; readonly reason: QueueWaitReason }
  | { readonly type: "pause"; readonly reason: QueuePauseReason };

export interface QueueWorld {
  readonly paused: boolean;
  /** The environment is connected and its threads are current, not a cached copy. */
  readonly isLive: (environmentId: EnvironmentId) => boolean;
  readonly thread: (ref: ScopedThreadRef) => EnvironmentThreadShell | null;
  readonly hasProject: (environmentId: EnvironmentId, projectId: ProjectId) => boolean;
}

const wait = (reason: QueueWaitReason): QueueDecision => ({ type: "wait", reason });
const pause = (reason: QueuePauseReason): QueueDecision => ({ type: "pause", reason });

export function queueItemSession(item: Pick<QueueItem, "target" | "newThreadId">): ScopedThreadRef {
  return item.target.kind === "thread"
    ? item.target.ref
    : { environmentId: item.target.environmentId, threadId: item.newThreadId };
}

/** "start" only for a run that completed and left nothing pending, running or waiting. */
function decideAfterSession(
  ref: ScopedThreadRef,
  afterRunId: string | null | undefined,
  world: QueueWorld,
): QueueDecision {
  if (!world.isLive(ref.environmentId)) return wait("offline");
  const thread = world.thread(ref);
  if (thread === null) return wait("missing");
  const run = thread.latestRun;
  if (run === null || run.runId === afterRunId) return wait("not-run");
  switch (resolveThreadListStatus(thread)) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return wait("needs-user");
    case "connecting":
    case "reconnecting":
    case "offline":
      return wait("offline");
    case "preparing":
    case "working":
    case "waiting":
      return wait("working");
    case "limited":
      return thread.limitRecovery?.autoResume === true ? wait("working") : pause("limited");
    case "failed":
      return pause("failed");
    case "ready":
      break;
  }
  if (run.status === "failed") return pause("failed");
  if (
    run.status === "interrupted" ||
    run.status === "cancelled" ||
    run.status === "rolled_back" ||
    thread.source.latestRunStopRequested === true
  ) {
    return pause("stopped");
  }
  if (run.status !== "completed" || (thread.runningSubagentCount ?? 0) > 0) return wait("working");
  if (thread.hasActionableProposedPlan) return wait("needs-user");
  return { type: "start", runId: run.runId };
}

/** What the session before `index` says, leaving out where the item itself would run. */
export function decideAfter(
  items: ReadonlyArray<QueueItem>,
  index: number,
  after: QueueAfter,
  world: QueueWorld,
): QueueDecision {
  if (after.kind === "thread") return decideAfterSession(after.ref, after.afterRunId, world);
  const previous = items[index - 1];
  if (previous === undefined) return wait("no-previous");
  switch (previous.state) {
    case "waiting":
    case "starting":
      return wait("previous-waiting");
    case "paused":
    case "failed":
      return wait("previous-stuck");
    case "started":
      return decideAfterSession(queueItemSession(previous), previous.afterRunId, world);
  }
}

function targetBlock(item: QueueItem, world: QueueWorld): QueueWaitReason | null {
  const { target } = item;
  if (target.kind === "project") {
    if (!world.isLive(target.environmentId)) return "target-offline";
    return world.hasProject(target.environmentId, target.projectId) ? null : "target-missing";
  }
  if (!world.isLive(target.ref.environmentId)) return "target-offline";
  const thread = world.thread(target.ref);
  if (thread === null || thread.archivedAt !== null) return "target-missing";
  if (item.forced) return null;
  const status = resolveThreadListStatus(thread);
  return status === "ready" || status === "failed" ? null : "target-busy";
}

/** What should happen now to a waiting item. */
export function decideQueueItem(
  items: ReadonlyArray<QueueItem>,
  index: number,
  world: QueueWorld,
): QueueDecision {
  const item = items[index]!;
  if (world.paused) return wait("all-paused");
  const after: QueueDecision = item.forced
    ? { type: "start", runId: null }
    : decideAfter(items, index, item.after, world);
  if (after.type !== "start") return after;
  const blocked = targetBlock(item, world);
  return blocked === null ? after : wait(blocked);
}

const isMovable = (item: QueueItem | undefined) =>
  item !== undefined && item.state !== "starting" && item.state !== "started";

export function canMoveQueueItem(items: ReadonlyArray<QueueItem>, index: number, step: 1 | -1) {
  return isMovable(items[index]) && isMovable(items[index + step]);
}

export function moveQueueItem(
  items: ReadonlyArray<QueueItem>,
  id: string,
  step: 1 | -1,
): ReadonlyArray<QueueItem> {
  const index = items.findIndex((item) => item.id === id);
  if (index === -1 || !canMoveQueueItem(items, index, step)) return items;
  const next = [...items];
  next[index] = items[index + step]!;
  next[index + step] = items[index]!;
  return next;
}

/** An item that followed the removed one waits for what the removed one stood for. */
export function removeQueueItem(
  items: ReadonlyArray<QueueItem>,
  id: string,
): ReadonlyArray<QueueItem> {
  const index = items.findIndex((item) => item.id === id);
  const removed = items[index];
  if (removed === undefined || removed.state === "starting") return items;
  const inherited: QueueAfter =
    removed.state === "started"
      ? {
          kind: "thread",
          ref: queueItemSession(removed),
          title: removed.target.title,
          afterRunId: removed.afterRunId ?? null,
        }
      : removed.after;
  return items.flatMap((item, position) => {
    if (position === index) return [];
    return position === index + 1 && item.after.kind === "previous"
      ? [{ ...item, after: inherited }]
      : [item];
  });
}
