import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadPendingApproval } from "@t3tools/client-runtime/state/thread-requests";
import { RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture, type ThreadFixtureOverrides } from "../test-fixtures";
import { buildBoard, type BuildBoardInput, canAnswerOnCard } from "./board.logic";

const NOW = "2026-03-09T12:00:00.000Z";

const thread = (id: string, overrides: ThreadFixtureOverrides = {}) =>
  makeThreadFixture({
    id: ThreadId.make(id),
    title: id,
    createdAt: "2026-03-09T10:00:00.000Z",
    lastVisitedAt: "2026-03-09T11:00:00.000Z",
    latestRun: null,
    runtime: null,
    ...overrides,
  });
type Thread = ReturnType<typeof thread>;

const keyOf = (shell: Thread) => scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id));

const run = (status: "completed" | "failed", completedAt: string) =>
  ({
    runId: RunId.make("run"),
    status,
    requestedAt: "2026-03-09T10:30:00.000Z",
    startedAt: "2026-03-09T10:30:00.000Z",
    completedAt,
    assistantMessageId: null,
  }) satisfies Thread["latestRun"];

const runtime = (status: "running" | "failed") =>
  ({
    status,
    activeRunId: null,
    providerInstanceId: thread("x").providerInstanceId,
    providerName: null,
    lastError: null,
    updatedAt: NOW,
  }) satisfies Thread["runtime"];

function board(shells: readonly Thread[], input: Partial<BuildBoardInput> = {}) {
  const result = buildBoard({
    shells,
    delegatedUnderParent: new Set(),
    parents: {},
    scopedProjectKeys: null,
    lastVisitedAtById: {},
    now: NOW,
    ...input,
  });
  return Object.fromEntries(
    Object.entries(result).map(([column, cards]) => [
      column,
      cards.map(({ main, nested }) =>
        [main, ...nested].map((member) => member.shell.title).join(" > "),
      ),
    ]),
  );
}

describe("buildBoard", () => {
  it("sorts sessions into columns and leaves settled and archived ones out", () => {
    const seen = "2026-03-09T10:45:00.000Z";
    const unseen = "2026-03-09T11:30:00.000Z";
    expect(
      board([
        thread("snoozed", {
          snoozedUntil: "2026-03-10T00:00:00.000Z",
          snoozedAt: "2026-03-09T11:59:00.000Z",
          latestUserMessageAt: "2026-03-09T11:58:00.000Z",
        }),
        thread("read", { latestRun: run("completed", seen) }),
        thread("done", { latestRun: run("completed", unseen) }),
        thread("failed", { latestRun: run("failed", unseen), runtime: runtime("failed") }),
        thread("failed and seen", { latestRun: run("failed", seen), runtime: runtime("failed") }),
        thread("running", { runtime: runtime("running") }),
        thread("asking", { hasPendingApprovals: true, runtime: runtime("running") }),
        thread("plan", {
          interactionMode: "plan",
          hasActionableProposedPlan: true,
          latestRun: run("completed", seen),
        }),
        thread("settled", { settledOverride: "settled", hasPendingApprovals: true }),
        thread("archived", { archivedAt: NOW }),
      ]),
    ).toEqual({
      needs: ["failed", "plan", "asking"],
      working: ["running"],
      finished: ["done"],
      idle: ["failed and seen", "read", "snoozed"],
    });
  });

  it("puts a main session where its nested ones need it, by sidebar nesting or by group", () => {
    const main = thread("main");
    const child = thread("child", { hasPendingApprovals: true });
    const group = { id: "g", name: "Group" } as NonNullable<Thread["group"]>;
    const first = thread("first", { group, createdAt: "2026-03-09T09:00:00.000Z" });
    const second = thread("second", { group, runtime: runtime("running") });
    const input = { parents: { [keyOf(child)]: keyOf(main) } };
    expect(board([child, main, second, first], input)).toEqual({
      needs: ["main > child"],
      working: ["first > second"],
      finished: [],
      idle: [],
    });
    // A session whose main one is settled stands on its own.
    expect(board([child, { ...main, settledOverride: "settled" }], input).needs).toEqual(["child"]);
  });

  it("lists delegated work under its parent without moving the parent", () => {
    const parent = thread("parent");
    const delegated = (id: string, overrides: ThreadFixtureOverrides) =>
      thread(id, {
        delegatedFrom: {
          environmentId: parent.environmentId,
          threadId: parent.id,
        } as Thread["delegatedFrom"],
        ...overrides,
      });
    const working = delegated("task", { runtime: runtime("running") });
    const asking = delegated("asking task", { hasPendingUserInput: true });
    expect(
      board([parent, working, asking], {
        delegatedUnderParent: new Set([keyOf(working), keyOf(asking)]),
      }).idle,
    ).toEqual(["parent > task"]);
  });
});

describe("canAnswerOnCard", () => {
  const approval: ThreadPendingApproval = {
    requestId: RuntimeRequestId.make("request"),
    requestKind: "command",
    createdAt: NOW,
    detail: "git status",
    responseCapability: "live",
  };

  it("refuses whatever the card would not show in full", () => {
    expect(canAnswerOnCard(approval)).toBe(true);
    const { detail: _, ...withoutText } = approval;
    expect(canAnswerOnCard(withoutText)).toBe(false);
    expect(canAnswerOnCard({ ...approval, detail: "x".repeat(300) })).toBe(false);
    expect(canAnswerOnCard({ ...approval, detail: "a\n".repeat(10) })).toBe(false);
    expect(canAnswerOnCard({ ...approval, requestKind: "file-change" })).toBe(false);
    expect(canAnswerOnCard({ ...approval, responseCapability: "not_resumable" })).toBe(false);
    expect(
      canAnswerOnCard({ ...approval, options: [{ decision: "accept", label: "Allow" }] }),
    ).toBe(false);
  });
});
