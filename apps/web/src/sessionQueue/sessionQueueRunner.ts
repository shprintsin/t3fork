import * as Atom from "effect/reactivity/Atom";

import { RELEASED_COMPLETION_GRACE_MS } from "../components/ThreadNotificationCoordinator.logic";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readThreadShell } from "../state/entities";
import { environmentProjects } from "../state/projects";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { environmentThreadShells } from "../state/threads";
import { startManagerSessionNaming } from "./managerSession";
import { sendQueueItem } from "./sendQueueItem";
import { decideQueueItem, type QueueDecision, type QueueWorld } from "./sessionQueue.logic";
import {
  claimItem,
  markItemFailed,
  markItemStarted,
  pauseInterruptedStarts,
  pauseItem,
  useSessionQueueStore,
} from "./sessionQueueStore";

const RUNNER_LOCK = "t3fork:session-queue-runner";

/** Without Web Locks (a page served over plain http) nothing could stop two tabs from both sending. */
export const canRunSessionQueue = typeof navigator !== "undefined" && "locks" in navigator;

const queueAtom = Atom.make((get) => {
  get.addFinalizer(useSessionQueueStore.subscribe((state) => get.setSelf(state)));
  return useSessionQueueStore.getState();
});

/** What each waiting item waits for now, by item id. */
export const sessionQueueDecisionsAtom = Atom.make((get): ReadonlyMap<string, QueueDecision> => {
  const { items, paused } = get(queueAtom);
  const world: QueueWorld = {
    paused,
    isLive: (environmentId) => get(liveShellEnvironmentIdsAtom).has(environmentId),
    thread: (ref) => get(environmentThreadShells.threadShellAtom(ref)),
    hasProject: (environmentId, projectId) =>
      get(environmentProjects.projectAtom({ environmentId, projectId })) !== null,
  };
  return new Map(
    items.flatMap((item, index) =>
      item.state === "waiting" ? [[item.id, decideQueueItem(items, index, world)] as const] : [],
    ),
  );
});

function runQueue(): () => void {
  const timers = new Map<
    string,
    { readonly key: string; readonly timer: ReturnType<typeof setTimeout> }
  >();
  const sent = new Set<string>();

  const start = async (id: string) => {
    const item = useSessionQueueStore.getState().items.find((candidate) => candidate.id === id);
    if (item?.state !== "waiting") return;
    const attempt = `${item.commandId}:${item.attempt}`;
    if (sent.has(attempt)) return pauseItem(id, "unconfirmed");
    const latestRunId =
      item.target.kind === "thread"
        ? (readThreadShell(item.target.ref)?.latestRun?.runId ?? null)
        : null;
    const claimed = claimItem(item, latestRunId);
    if (claimed === null) return;
    sent.add(attempt);
    const outcome = await sendQueueItem(claimed).catch(() => ({ type: "unconfirmed" as const }));
    if (outcome.type === "started") markItemStarted(id);
    else if (outcome.type === "failed") markItemFailed(id, outcome.error);
    else pauseItem(id, "unconfirmed");
  };

  const cancel = (id: string) => {
    clearTimeout(timers.get(id)?.timer);
    timers.delete(id);
  };

  const act = (id: string) => {
    timers.delete(id);
    const decision = appAtomRegistry.get(sessionQueueDecisionsAtom).get(id);
    if (decision?.type === "pause") pauseItem(id, decision.reason);
    // A throw before the send, such as full storage, sends nothing.
    if (decision?.type === "start") {
      void start(id).catch((error: unknown) => console.error("Session queue start failed", error));
    }
  };

  const sync = (decisions: ReadonlyMap<string, QueueDecision>) => {
    for (const id of timers.keys()) if (!decisions.has(id)) cancel(id);
    for (const [id, decision] of decisions) {
      if (decision.type === "wait") {
        cancel(id);
        continue;
      }
      const key = JSON.stringify(decision);
      if (timers.get(id)?.key === key) continue;
      cancel(id);
      // A finished run can be followed at once by a queued message, a wake or a restart.
      const forced = decision.type === "start" && decision.runId === null;
      const timer = setTimeout(() => act(id), forced ? 0 : RELEASED_COMPLETION_GRACE_MS);
      timers.set(id, { key, timer });
    }
  };

  pauseInterruptedStarts();
  const unsubscribe = appAtomRegistry.subscribe(sessionQueueDecisionsAtom, sync, {
    immediate: true,
  });
  return () => {
    unsubscribe();
    for (const id of timers.keys()) cancel(id);
  };
}

/**
 * Runs the queue while this page is open. One page per browser profile holds the lock, so a second
 * tab takes over only when the first one closes.
 */
export function startSessionQueue(): () => void {
  if (!canRunSessionQueue) return () => undefined;
  const closed = new AbortController();
  void navigator.locks
    .request(RUNNER_LOCK, { signal: closed.signal }, async () => {
      const stops = [runQueue(), startManagerSessionNaming()];
      await new Promise((resolve) => closed.signal.addEventListener("abort", resolve));
      for (const stop of stops) stop();
    })
    .catch((error: unknown) => {
      if (!closed.signal.aborted) console.error("Session queue stopped", error);
    });
  return () => closed.abort();
}
