import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { describe, expect, it } from "vite-plus/test";

import {
  decideQueueItem,
  moveQueueItem,
  type QueueItem,
  type QueueWorld,
  removeQueueItem,
} from "./sessionQueue.logic";

const environmentId = EnvironmentId.make("env");
const ref = (id: string): ScopedThreadRef => ({ environmentId, threadId: ThreadId.make(id) });

function shell(status: string, overrides: object = {}) {
  return {
    latestRun: { runId: "run-1", status },
    runtime: { status },
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingBackgroundTasks: [],
    runningSubagentCount: 0,
    hasActionableProposedPlan: false,
    archivedAt: null,
    limitRecovery: null,
    source: {},
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

function item(id: string, overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    id,
    prompt: id,
    after: { kind: "thread", ref: ref("x"), title: "X" },
    target: {
      kind: "project",
      environmentId,
      projectId: ProjectId.make("project"),
      title: "Project",
    },
    state: "waiting",
    commandId: CommandId.make(`command-${id}`),
    messageId: MessageId.make(`message-${id}`),
    newThreadId: ThreadId.make(`new-${id}`),
    attempt: 0,
    forced: false,
    ...overrides,
  };
}

function world(
  threads: Record<string, EnvironmentThreadShell>,
  overrides: Partial<QueueWorld> = {},
): QueueWorld {
  return {
    paused: false,
    isLive: () => true,
    thread: ({ threadId }) => threads[threadId] ?? null,
    hasProject: () => true,
    ...overrides,
  };
}

const start = { type: "start", runId: "run-1" };
const wait = (reason: string) => ({ type: "wait", reason });
const pause = (reason: string) => ({ type: "pause", reason });

describe("decideQueueItem", () => {
  it.each([
    ["completed", shell("completed"), start],
    ["running", shell("running"), wait("working")],
    ["queued follow-up", shell("queued"), wait("working")],
    ["background work", shell("completed", { runtime: { status: "idle" } }), wait("working")],
    ["running subagent", shell("completed", { runningSubagentCount: 1 }), wait("working")],
    ["approval", shell("running", { hasPendingApprovals: true }), wait("needs-user")],
    ["open question", shell("completed", { hasPendingUserInput: true }), wait("needs-user")],
    [
      "plan to approve",
      shell("completed", { hasActionableProposedPlan: true }),
      wait("needs-user"),
    ],
    ["failed", shell("failed"), pause("failed")],
    [
      "usage limit",
      shell("failed", { runtime: { status: "failed", lastErrorClass: "usage_limit" } }),
      pause("limited"),
    ],
    ["stopped", shell("interrupted"), pause("stopped")],
    [
      "stop requested",
      shell("completed", { source: { latestRunStopRequested: true } }),
      pause("stopped"),
    ],
    ["never run", shell("completed", { latestRun: null, runtime: null }), wait("not-run")],
  ])("after a session that is %s", (_name, thread, expected) => {
    expect(decideQueueItem([item("a")], 0, world({ x: thread }))).toEqual(expected);
  });

  it("does not take a disconnected or unknown session for a finished one", () => {
    const done = { x: shell("completed") };
    expect(decideQueueItem([item("a")], 0, world(done, { isLive: () => false }))).toEqual(
      wait("offline"),
    );
    expect(decideQueueItem([item("a")], 0, world({}))).toEqual(wait("missing"));
  });

  it("waits for the previous item's own run, not the one its session had before", () => {
    const items = [
      item("a", {
        state: "started",
        target: { kind: "thread", ref: ref("y"), title: "Y" },
        afterRunId: "run-1",
      }),
      item("b", { after: { kind: "previous" } }),
    ];
    const at = (runId: string) =>
      world({ y: shell("completed", { latestRun: { runId, status: "completed" } }) });
    expect(decideQueueItem(items, 1, at("run-1"))).toEqual(wait("not-run"));
    expect(decideQueueItem(items, 1, at("run-2"))).toEqual({ type: "start", runId: "run-2" });
  });

  it("holds a chain behind an item that did not start", () => {
    const chain = (state: QueueItem["state"]) => [
      item("a", { state }),
      item("b", { after: { kind: "previous" } }),
    ];
    const done = world({ x: shell("completed") });
    expect(decideQueueItem(chain("starting"), 1, done)).toEqual(wait("previous-waiting"));
    expect(decideQueueItem(chain("paused"), 1, done)).toEqual(wait("previous-stuck"));
    expect(decideQueueItem([item("b", { after: { kind: "previous" } })], 0, done)).toEqual(
      wait("no-previous"),
    );
  });

  it("lets a forced item skip its predecessor but not the pause or a missing connection", () => {
    const items = [item("a", { forced: true })];
    const failed = { x: shell("failed") };
    expect(decideQueueItem(items, 0, world(failed))).toEqual({ type: "start", runId: null });
    expect(decideQueueItem(items, 0, world(failed, { paused: true }))).toEqual(wait("all-paused"));
    expect(decideQueueItem(items, 0, world(failed, { isLive: () => false }))).toEqual(
      wait("target-offline"),
    );
  });

  it("waits for a busy target session", () => {
    const items = [item("a", { target: { kind: "thread", ref: ref("y"), title: "Y" } })];
    const threads = { x: shell("completed"), y: shell("running") };
    expect(decideQueueItem(items, 0, world(threads))).toEqual(wait("target-busy"));
  });
});

describe("editing the list", () => {
  it("hands a removed item's place to the one after it", () => {
    const next = item("b", { after: { kind: "previous" } });
    expect(removeQueueItem([item("a"), next], "a")[0]?.after).toEqual(item("a").after);
    expect(
      removeQueueItem([item("a", { state: "started", afterRunId: "run-1" }), next], "a")[0]?.after,
    ).toEqual({ kind: "thread", ref: ref("new-a"), title: "Project", afterRunId: "run-1" });
  });

  it("does not move past an item that already started", () => {
    const items = [item("a", { state: "started" }), item("b"), item("c")];
    expect(moveQueueItem(items, "b", -1)).toBe(items);
    expect(moveQueueItem(items, "c", -1).map(({ id }) => id)).toEqual(["a", "c", "b"]);
  });
});
