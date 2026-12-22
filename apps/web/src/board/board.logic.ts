import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import {
  approvalTextParts,
  type ThreadPendingApproval,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  effectiveSnoozed,
  hasUnseenRunFailure,
} from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { resolveListedAncestorThreadRef } from "@t3tools/client-runtime/state/threads";
import { msg } from "gt-react";

import { resolveThreadLastVisitedAt, resolveThreadStatusPill } from "../components/Sidebar.logic";

/** In order of urgency: a card with nested sessions sits in the first column any of them needs. */
export const BOARD_COLUMNS = ["needs", "working", "finished", "idle"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export interface BoardMember {
  readonly key: string;
  readonly shell: EnvironmentThreadShell;
  readonly column: BoardColumn;
  readonly snoozed: boolean;
}

export interface BoardCardData {
  readonly main: BoardMember;
  readonly nested: readonly BoardMember[];
  readonly column: BoardColumn;
}

const keyOf = (shell: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id));

/** The violet "Plan Ready" the thread pill shows; the row status alone reads it as ready. */
export function planReadyPill(shell: EnvironmentThreadShell, lastVisitedAt: string | undefined) {
  const pill = resolveThreadStatusPill({ thread: { ...shell, lastVisitedAt } });
  return pill?.label === msg("Plan Ready") ? pill : null;
}

/** The column for a session, from the same status its sidebar row shows. */
export function resolveBoardColumn(
  shell: EnvironmentThreadShell,
  lastVisitedAt: string | undefined,
  now: string,
): BoardColumn {
  if (effectiveSnoozed(shell, { now })) return "idle";
  const seen = { ...shell, lastVisitedAt };
  const status = resolveThreadListRowStatus(seen);
  switch (status) {
    case "approval":
    case "input":
    case "action":
    case "request":
    case "failed":
      return "needs";
    case "limited":
      return hasUnseenRunFailure(seen) ? "needs" : "idle";
    case "connecting":
    case "reconnecting":
    case "offline":
    case "preparing":
    case "working":
    case "waiting":
      return "working";
    case "ready":
      if (planReadyPill(shell, lastVisitedAt) !== null) return "needs";
      return hasUnseenCompletion(seen) ? "finished" : "idle";
  }
}

export interface BuildBoardInput {
  readonly shells: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  /** The sidebar's nesting: the key of a session to the key of its main session. */
  readonly parents: Readonly<Record<string, string>>;
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly lastVisitedAtById: Readonly<Record<string, string>>;
  readonly now: string;
}

export function buildBoard(input: BuildBoardInput): Record<BoardColumn, BoardCardData[]> {
  const { shells, delegatedUnderParent, parents, now } = input;
  const memberOf = (shell: EnvironmentThreadShell): BoardMember => {
    const key = keyOf(shell);
    const lastVisitedAt = resolveThreadLastVisitedAt(
      shell.lastVisitedAt,
      input.lastVisitedAtById[key],
    );
    return {
      key,
      shell,
      column: resolveBoardColumn(shell, lastVisitedAt, now),
      snoozed: effectiveSnoozed(shell, { now }),
    };
  };

  const listed = new Map<string, BoardMember>();
  for (const shell of filterVisibleThreadListThreads(shells, {
    delegatedUnderParent,
    scopedProjectKeys: input.scopedProjectKeys,
  })) {
    if (shell.settledOverride === "settled") continue;
    const member = memberOf(shell);
    listed.set(member.key, member);
  }

  // The same rules as the sidebar: one level, within one project.
  const parentOf = ({ key, shell }: BoardMember): BoardMember | undefined => {
    const parentKey = parents[key];
    if (!parentKey || parents[parentKey]) return undefined;
    const parent = listed.get(parentKey);
    return parent?.shell.projectId === shell.projectId &&
      parent.shell.environmentId === shell.environmentId
      ? parent
      : undefined;
  };
  // A group has no main session of its own; its first session stands for it.
  const groupMains = new Map<string, BoardMember>();
  for (const member of listed.values()) {
    const groupId = member.shell.group?.id;
    if (groupId === undefined || parentOf(member)) continue;
    const main = groupMains.get(groupId);
    if (!main || member.shell.createdAt < main.shell.createdAt) groupMains.set(groupId, member);
  }
  const mainOf = (member: BoardMember): BoardMember => {
    const top = parentOf(member) ?? member;
    return (top.shell.group && groupMains.get(top.shell.group.id)) || top;
  };

  const nestedByMain = new Map<string, BoardMember[]>();
  const nest = (main: BoardMember, member: BoardMember) => {
    const siblings = nestedByMain.get(main.key);
    if (siblings) siblings.push(member);
    else nestedByMain.set(main.key, [member]);
  };
  const columns = new Map<string, BoardColumn>();
  for (const member of listed.values()) {
    const main = mainOf(member);
    if (main !== member) nest(main, member);
    const current = columns.get(main.key);
    if (!current || BOARD_COLUMNS.indexOf(member.column) < BOARD_COLUMNS.indexOf(current)) {
      columns.set(main.key, member.column);
    }
  }

  // Side chats and delegated tasks have no row. What they ask already shows in their parent's
  // status, so they never move a card; subagents are counted by the parent's shell.
  for (const shell of shells) {
    if (shell.archivedAt !== null || shell.settledOverride === "settled") continue;
    if (shell.lineage.sideChat !== true && !delegatedUnderParent.has(keyOf(shell))) continue;
    const member = memberOf(shell);
    if (member.column !== "working" && member.column !== "needs") continue;
    const ancestor = listed.get(
      scopedThreadKey(
        resolveListedAncestorThreadRef(scopeThreadRef(shell.environmentId, shell.id), shells),
      ),
    );
    if (!ancestor) continue;
    if (member.column === "needs" && ancestor.shell.pendingSubagentRequest == null) continue;
    nest(mainOf(ancestor), member);
  }

  const activityAt = new Map<string, number>();
  const cards: BoardCardData[] = [];
  for (const [key, column] of columns) {
    const main = listed.get(key)!;
    const nested = nestedByMain.get(key) ?? [];
    cards.push({ main, nested, column });
    activityAt.set(
      key,
      Math.max(
        ...[main, ...nested].map(
          ({ shell }) => Date.parse(resolveThreadActivityTimestamp(shell) ?? "") || 0,
        ),
      ),
    );
  }
  cards.sort(
    (a, b) =>
      Number(a.main.snoozed) - Number(b.main.snoozed) ||
      activityAt.get(b.main.key)! - activityAt.get(a.main.key)! ||
      a.main.key.localeCompare(b.main.key),
  );
  const board: Record<BoardColumn, BoardCardData[]> = {
    needs: [],
    working: [],
    finished: [],
    idle: [],
  };
  for (const card of cards) board[card.column].push(card);
  return board;
}

const LINE_LENGTH = 240;

/** One line of what is happening: the error a run ended with, or the latest visible message. */
export function boardCardLine(shell: EnvironmentThreadShell | null): string {
  if (shell === null) return "";
  const error = shell.runtime?.status === "failed" ? shell.runtime.lastError : null;
  const text = (error || shell.source.latestVisibleMessage?.text || "").trimStart();
  return text.split("\n", 1)[0]!.slice(0, LINE_LENGTH);
}

const CARD_TEXT_LENGTH = 240;
const CARD_TEXT_LINES = 6;

/** Whether the card shows all there is to know before answering; otherwise the user opens the session. */
export function canAnswerOnCard(approval: ThreadPendingApproval): boolean {
  const { detail, options } = approval;
  if (approval.responseCapability !== "live" || !detail?.trim()) return false;
  // These name what they ask without showing all of it, such as the change itself.
  if (approval.requestKind === "file-change") return false;
  if (approval.pushHooks || approval.fullAccessOverride) return false;
  if (detail.length > CARD_TEXT_LENGTH || detail.split("\n").length > CARD_TEXT_LINES) return false;
  if (approvalTextParts(detail).hiddenLength > 0) return false;
  return (
    options === undefined ||
    (["accept", "decline"] as const).every((decision) =>
      options.some((option) => option.decision === decision && !option.warning),
    )
  );
}
