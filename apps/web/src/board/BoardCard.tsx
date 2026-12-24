import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  PendingThreadRequests,
  ThreadPendingApproval,
} from "@t3tools/client-runtime/state/thread-requests";
import { canSnooze, threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import * as Atom from "effect/reactivity/Atom";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import {
  AlarmClockIcon,
  AlarmClockOffIcon,
  CheckIcon,
  ChevronRightIcon,
  MessageSquareIcon,
  SquareIcon,
} from "lucide-react";
import { type ReactElement, useState } from "react";

import { ApprovalText } from "../components/chat/ApprovalText";
import { requestCustomSnooze } from "../components/customSnoozeDialogStore";
import { resolveThreadLastVisitedAt } from "../components/Sidebar.logic";
import { pickSnoozePreset, resolveSnoozePresets } from "../components/Sidebar.snooze";
import {
  RelativeTimeLabel,
  resolveSidebarThreadStatus,
  SnoozeWakeLabel,
  ThreadTopStatusLabel,
  TopStatusIcon,
} from "../components/sidebar/SidebarThreadRow";
import { Button } from "../components/ui/button";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../components/ui/menu";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { Textarea } from "../components/ui/textarea";
import { useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { deriveCanInterruptRunningThread } from "../session-logic";
import { SessionMetaButton } from "../sessionMeta/SessionMetaButton";
import { SessionStageLabel } from "../sessionMeta/SessionStageLabel";
import { useEnvironmentScope, useEnvironmentScopeDenied } from "../state/session";
import {
  childThreadApprovalsAtom,
  environmentThreadDetails,
  environmentThreadShells,
} from "../state/threads";
import { textDirection } from "../textDirection";
import { useUiStateStore } from "../uiStateStore";
import {
  boardCardLine,
  type BoardCardData,
  type BoardMember,
  canAnswerOnCard,
  planReadyPill,
} from "./board.logic";
import { startBoardCardDrag } from "./boardDrag";
import { useBoardStore } from "./boardStore";
import type { BoardActions } from "./useBoardActions";

const NO_REQUESTS_ATOM = Atom.make<PendingThreadRequests | null>(null);

const APPROVAL_LABELS = {
  command: msg("Command approval"),
  "file-change": msg("File change approval"),
  "file-read": msg("File read approval"),
  permission: msg("App permission approval"),
  "mcp-elicitation": msg("App access approval"),
} satisfies Record<ThreadPendingApproval["requestKind"], string>;

function useMemberStatus({ key, shell }: BoardMember, now: string) {
  const gt = useGT();
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[key]);
  const lastVisitedAt = resolveThreadLastVisitedAt(shell.lastVisitedAt, localLastVisitedAt);
  return {
    ...resolveSidebarThreadStatus(shell, lastVisitedAt, threadWokeAt(shell, { now }), gt),
    planPill: planReadyPill(shell, lastVisitedAt),
  };
}

function MemberStatus({ member, now }: { member: BoardMember; now: string }) {
  const m = useMessages();
  const { shell, snoozed, column } = member;
  const { status, topStatus, planPill } = useMemberStatus(member, now);
  if (snoozed && shell.snoozedUntil !== null) {
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <AlarmClockIcon aria-hidden className="size-3" />
        <T>Snoozed</T> <SnoozeWakeLabel snoozedUntil={shell.snoozedUntil} />
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      {planPill ? (
        <span className={cn("inline-flex items-center gap-1 font-medium", planPill.colorClass)}>
          <TopStatusIcon icon="input" />
          {m(planPill.label)}
        </span>
      ) : topStatus ? (
        <ThreadTopStatusLabel topStatus={topStatus} status={status} thread={shell} />
      ) : null}
      {column === "working" ? null : (
        <span className="text-muted-foreground tabular-nums">
          <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(shell)} />
        </span>
      )}
    </span>
  );
}

/** Reads the live shell, whose message moves while the quiet one holds still. */
function MemberLine({ shell }: { shell: EnvironmentThreadShell }) {
  const line = useAtomValue(
    environmentThreadShells.threadShellAtom(scopeThreadRef(shell.environmentId, shell.id)),
    boardCardLine,
  );
  return line === "" ? null : (
    <p className="truncate text-xs text-muted-foreground" dir={textDirection(line)}>
      {line}
    </p>
  );
}

function OpenToAnswer({
  shell,
  actions,
}: {
  shell: EnvironmentThreadShell;
  actions: BoardActions;
}) {
  return (
    <div data-board-actions>
      <Button size="xs" variant="outline" onClick={() => void actions.open(shell)}>
        <T>Open to answer</T>
      </Button>
    </div>
  );
}

/** A pending approval in full with its answers, or a way to the session when a card can't hold it. */
function MemberApproval({
  shell,
  actions,
}: {
  shell: EnvironmentThreadShell;
  actions: BoardActions;
}) {
  const m = useMessages();
  const [responding, setResponding] = useState(false);
  const thread = scopeThreadRef(shell.environmentId, shell.id);
  // Only a session waiting for an approval reads its detail; the shell has no request text.
  const own = useAtomValue(
    shell.hasPendingApprovals
      ? environmentThreadDetails.pendingRequestsAtom(thread)
      : NO_REQUESTS_ATOM,
  );
  const ofChildren = useAtomValue(
    childThreadApprovalsAtom(shell.hasPendingApprovals ? null : thread),
  );
  const ownApproval = own?.approvals[0];
  const entry = ownApproval
    ? { thread, title: null, approval: ownApproval }
    : (ofChildren[0] ?? null);
  const canOperate = useEnvironmentScope(
    entry?.thread.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  if (entry === null || !canOperate || !canAnswerOnCard(entry.approval)) {
    return <OpenToAnswer shell={shell} actions={actions} />;
  }
  const { approval } = entry;
  const respond = async (decision: "accept" | "decline") => {
    if (responding) return;
    setResponding(true);
    await actions.respond(entry.thread, approval.requestId, decision);
    setResponding(false);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-board-actions>
      <p className="text-2xs text-muted-foreground">
        {[m(APPROVAL_LABELS[approval.requestKind]), entry.title, approval.appName]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <div className="border bg-background px-2 py-1">
        <ApprovalText text={approval.detail ?? ""} />
      </div>
      {approval.reason ? (
        <p className="text-xs text-muted-foreground wrap-anywhere">{approval.reason}</p>
      ) : null}
      <div className="flex gap-1.5">
        <Button size="xs" disabled={responding} onClick={() => void respond("accept")}>
          <T context="verb, response to an approval request">Approve</T>
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={responding}
          onClick={() => void respond("decline")}
        >
          <T context="verb, response to an approval request">Deny</T>
        </Button>
      </div>
    </div>
  );
}

function MemberRequest({
  shell,
  actions,
}: {
  shell: EnvironmentThreadShell;
  actions: BoardActions;
}) {
  const request = resolveThreadRequest(shell);
  if (request === null) return null;
  const Request = request === "approval" ? MemberApproval : OpenToAnswer;
  return <Request shell={shell} actions={actions} />;
}

/** The agent waits for an answer, which a follow-up message would not give. */
function awaitsAnswer(shell: EnvironmentThreadShell): boolean {
  const request = resolveThreadRequest(shell);
  return request !== null && request !== "request";
}

function FollowUp({ member, actions }: { member: BoardMember; actions: BoardActions }) {
  const gt = useGT();
  const text = useBoardStore((state) => state.drafts[member.key]);
  const setDraft = useBoardStore((state) => state.setDraft);
  const [sending, setSending] = useState(false);
  if (text === undefined || awaitsAnswer(member.shell)) return null;
  const send = async () => {
    if (sending || text.trim() === "") return;
    setSending(true);
    const sent = await actions.send(member.shell, text.trim());
    setSending(false);
    if (sent) setDraft(member.key, null);
  };
  return (
    <div data-board-actions className="relative z-10">
      <Textarea
        autoFocus
        size="sm"
        rows={1}
        aria-label={gt`Message to ${{ title: member.shell.title }}`}
        placeholder={gt`Enter to send, Esc to cancel`}
        value={text}
        disabled={sending}
        onChange={(event) => setDraft(member.key, event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setDraft(member.key, null);
          } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void send();
          }
        }}
      />
    </div>
  );
}

function CardAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactElement;
}) {
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button size="icon-xs" variant="ghost-muted" aria-label={label} onClick={onClick}>
          {children}
        </Button>
      }
    />
  );
}

function SnoozeAction({
  shell,
  actions,
}: {
  shell: EnvironmentThreadShell;
  actions: BoardActions;
}) {
  const gt = useGT();
  const messages = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [open, setOpen] = useState(false);
  const { environmentId } = shell;
  const presets = open
    ? // oxlint-disable-next-line react/purity -- Presets are resolved only while the menu is open, so each opening reads a fresh time.
      resolveSnoozePresets(new Date(), timestampFormat, environmentId, messages)
    : [];
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={<Button size="icon-xs" variant="ghost-muted" aria-label={gt`Snooze thread`} />}
      >
        <AlarmClockIcon />
      </MenuTrigger>
      <MenuPopup side="bottom" align="end">
        {presets.map((preset) => (
          <MenuItem
            key={preset.id}
            onClick={() => {
              const picked = pickSnoozePreset(
                presets,
                preset.id,
                timestampFormat,
                environmentId,
                messages,
              );
              if (picked) void actions.snooze(shell, picked.snoozedUntil);
            }}
          >
            {preset.label}
            <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
          </MenuItem>
        ))}
        {presets.length > 0 ? <MenuSeparator /> : null}
        <MenuItem
          onClick={async () => {
            const choice = await requestCustomSnooze();
            if (choice) void actions.snooze(shell, choice.snoozedUntil);
          }}
        >
          <T>Custom…</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

function CardActions({
  member,
  actions,
  now,
}: {
  member: BoardMember;
  actions: BoardActions;
  now: string;
}) {
  const gt = useGT();
  const setDraft = useBoardStore((state) => state.setDraft);
  const { key, shell, column, snoozed } = member;
  const canOperate = useEnvironmentScope(shell.environmentId, AuthOrchestrationOperateScope);
  // Settle and snooze queue while the environment is offline, as in the sidebar.
  const canTriage = !useEnvironmentScopeDenied(shell.environmentId, AuthOrchestrationOperateScope);
  const asks = awaitsAnswer(shell);
  // An idle runtime holds background work, which the same command stops.
  const canStop =
    canOperate &&
    (deriveCanInterruptRunningThread(true, shell.runtime) || shell.runtime?.status === "idle");
  return (
    <div data-board-actions className="relative z-10 ml-auto flex shrink-0 items-center">
      <SessionMetaButton threadRef={scopeThreadRef(member.shell.environmentId, member.shell.id)} />
      {canOperate && !asks ? (
        <CardAction label={gt`Message`} onClick={() => setDraft(key, "")}>
          <MessageSquareIcon />
        </CardAction>
      ) : null}
      {canStop ? (
        <CardAction
          label={gt({ context: "verb, stops the agent" })`Stop`}
          onClick={() => void actions.stop(shell)}
        >
          <SquareIcon />
        </CardAction>
      ) : null}
      {canTriage && snoozed ? (
        <CardAction
          label={gt({ context: "verb, ends a snooze" })`Wake`}
          onClick={() => void actions.wake(shell)}
        >
          <AlarmClockOffIcon />
        </CardAction>
      ) : canTriage && canSnooze(shell, { now }) ? (
        <SnoozeAction shell={shell} actions={actions} />
      ) : null}
      {canTriage && column !== "working" && !asks ? (
        <CardAction label={gt`Mark done`} onClick={() => void actions.settle(shell)}>
          <CheckIcon />
        </CardAction>
      ) : null}
    </div>
  );
}

function useNestedSummary(nested: readonly BoardMember[]): string {
  const gt = useGT();
  const count = (column: BoardMember["column"]) =>
    nested.filter((member) => member.column === column).length;
  const working = count("working");
  const needs = count("needs");
  const finished = count("finished");
  const idle = count("idle");
  return [
    working > 0 && gt`${{ count: working }} working`,
    needs > 0 &&
      gt`${plural(
        { count: needs },
        {
          one: part`${{ count: needs }} needs you`,
          other: part`${{ count: needs }} need you`,
        },
      )}`,
    finished > 0 && gt`${{ count: finished }} finished`,
    idle > 0 && gt`${{ count: idle }} idle`,
  ]
    .filter(Boolean)
    .join(", ");
}

function NestedSessions({
  card,
  actions,
  now,
}: {
  card: BoardCardData;
  actions: BoardActions;
  now: string;
}) {
  const summary = useNestedSummary(card.nested);
  const [expanded, setExpanded] = useState(false);
  const groupName = card.main.shell.group?.name;
  // Side chats and delegated tasks ask through the session they belong to.
  const asking = card.nested.filter(
    ({ column, shell }) =>
      column === "needs" && shell.lineage.sideChat !== true && shell.delegatedFrom === null,
  );
  return (
    <div data-board-actions className="relative z-10 flex flex-col border-l pl-2 text-xs">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex min-w-0 cursor-pointer items-center gap-1 text-left text-muted-foreground hover:text-foreground"
      >
        <ChevronRightIcon aria-hidden className={cn("size-3 shrink-0", expanded && "rotate-90")} />
        <span className="truncate">{groupName ? `${groupName} · ${summary}` : summary}</span>
      </button>
      {expanded
        ? card.nested.map((member) => (
            <button
              key={member.key}
              type="button"
              onClick={() => void actions.open(member.shell)}
              className="flex h-6 min-w-0 cursor-pointer items-center gap-2 pl-4 text-left hover:bg-accent"
            >
              <span className="min-w-0 flex-1 truncate" dir={textDirection(member.shell.title)}>
                {member.shell.title}
              </span>
              <span className="shrink-0 text-2xs">
                <MemberStatus member={member} now={now} />
              </span>
            </button>
          ))
        : null}
      {asking.map((member) => (
        <div key={member.key} className="flex min-w-0 flex-col gap-1 pt-1.5 pl-4">
          <span className="truncate" dir={textDirection(member.shell.title)}>
            {member.shell.title}
          </span>
          <MemberRequest shell={member.shell} actions={actions} />
        </div>
      ))}
    </div>
  );
}

export function BoardCard({
  card,
  projectName,
  environmentLabel,
  actions,
  now,
}: {
  card: BoardCardData;
  projectName: string | null;
  environmentLabel: string | null;
  actions: BoardActions;
  now: string;
}) {
  const gt = useGT();
  const { main, nested } = card;
  const { shell } = main;
  const subagents = shell.runningSubagentCount ?? 0;
  const place = [
    projectName,
    environmentLabel,
    subagents > 0 &&
      gt`${plural(
        { count: subagents },
        {
          one: part`${{ count: subagents }} subagent`,
          other: part`${{ count: subagents }} subagents`,
        },
      )}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <article
      data-board-item
      onPointerDown={(event) => startBoardCardDrag(event, shell)}
      className="relative flex shrink-0 flex-col gap-1 border bg-background px-2.5 py-2 select-none hover:border-muted-foreground/60 has-[[data-board-card]:focus-visible]:border-primary"
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          data-board-card
          dir={textDirection(shell.title)}
          onClick={() => void actions.open(shell)}
          className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm font-medium outline-none after:absolute after:inset-0 after:content-['']"
        >
          {shell.title}
        </button>
        <span className="shrink-0 text-xs">
          <MemberStatus member={main} now={now} />
        </span>
      </div>
      <MemberLine shell={shell} />
      <SessionStageLabel shell={shell} />
      {main.column === "needs" ? (
        <div className="relative z-10 empty:hidden">
          <MemberRequest shell={shell} actions={actions} />
        </div>
      ) : null}
      {nested.length > 0 ? <NestedSessions card={card} actions={actions} now={now} /> : null}
      <FollowUp member={main} actions={actions} />
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 truncate font-mono text-2xs text-muted-foreground">{place}</span>
        <CardActions member={main} actions={actions} now={now} />
      </div>
    </article>
  );
}
