import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedProjectKey,
  parseScopedThreadKey,
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { sideThreadKindOf } from "@t3tools/client-runtime/side-thread";
import { useNavigate } from "@tanstack/react-router";
import { msg, useGT, useMessages } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ListOrderedIcon,
  PauseIcon,
  PlayIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";

import { Button } from "../components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../components/ui/popover";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Textarea } from "../components/ui/textarea";
import { cn } from "../lib/utils";
import { useProjects, useQuietThreadShell, useQuietThreadShells } from "../state/entities";
import { environmentSummaries } from "../state/presentation";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { buildThreadRouteParams } from "../threadRoutes";
import { QueuePicker, type QueuePickerRow } from "./QueuePicker";
import {
  canMoveQueueItem,
  decideAfter,
  type QueueAfter,
  type QueueDecision,
  type QueueItem,
  type QueueItemState,
  queueItemSession,
  type QueuePauseReason,
  type QueueTarget,
  type QueueWaitReason,
} from "./sessionQueue.logic";
import { canRunSessionQueue, sessionQueueDecisionsAtom } from "./sessionQueueRunner";
import {
  addQueueItem,
  clearStarted,
  moveItem,
  rearmItem,
  removeItem,
  setQueuePaused,
  useSessionQueueStore,
} from "./sessionQueueStore";

const STATE_LABELS: Record<QueueItemState, string> = {
  waiting: msg("Waiting"),
  starting: msg("Starting"),
  started: msg("Started"),
  failed: msg("Not sent"),
  paused: msg("Paused"),
};

const STATE_CLASSES: Record<QueueItemState, string> = {
  waiting: "text-muted-foreground",
  starting: "text-info-foreground",
  started: "text-success-foreground",
  failed: "text-destructive-foreground",
  paused: "text-warning-foreground",
};

const WAIT_LABELS: Record<QueueWaitReason, string> = {
  "all-paused": msg("The queue is paused"),
  "no-previous": msg("Nothing is above it to wait for"),
  "previous-waiting": msg("The item above has not started"),
  "previous-stuck": msg("The item above needs you"),
  offline: msg("Its machine is not connected"),
  missing: msg("The session is not in the list"),
  "not-run": msg("The session has not run yet"),
  working: msg("The session is still working"),
  "needs-user": msg("The session waits for your answer"),
  "target-offline": msg("The machine to run on is not connected"),
  "target-missing": msg("The place to run is gone"),
  "target-busy": msg("The session to run in is busy"),
};

const PAUSE_LABELS: Record<QueuePauseReason, string> = {
  failed: msg("The session before it failed"),
  stopped: msg("The session before it was stopped"),
  limited: msg("The session before it hit a usage limit"),
  unconfirmed: msg("May already have started. Check the session first"),
};

const isHeldForUser = (decision: QueueDecision | undefined) =>
  decision?.type === "wait" && decision.reason === "needs-user";

function QueueRow({
  items,
  index,
  decision,
  onOpenSession,
}: {
  items: ReadonlyArray<QueueItem>;
  index: number;
  decision: QueueDecision | undefined;
  onOpenSession: (item: QueueItem) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const queuePaused = useSessionQueueStore((state) => state.paused);
  const item = items[index]!;
  const unconfirmed = item.pauseReason === "unconfirmed";
  const shownState = isHeldForUser(decision) ? "paused" : item.state;
  const mayHaveSession = item.state === "started" || unconfirmed;
  const reason =
    item.state === "failed"
      ? item.error
      : item.state === "paused"
        ? m(PAUSE_LABELS[item.pauseReason ?? "unconfirmed"])
        : decision?.type === "wait"
          ? m(WAIT_LABELS[decision.reason])
          : decision?.type === "start"
            ? gt`Starts in a few seconds`
            : null;
  const place =
    item.target.kind === "thread"
      ? item.target.title
      : gt`new session in ${{ project: item.target.title }}`;
  const after = item.after.kind === "thread" ? item.after.title : gt`the item above`;
  const canStart = item.state === "waiting" || item.state === "paused" || item.state === "failed";
  return (
    <li className="flex flex-col gap-1 border-b px-3 py-2 text-xs">
      <div className="flex items-baseline gap-2">
        <span className={cn("shrink-0 font-mono", STATE_CLASSES[shownState])}>
          {index + 1} {m(STATE_LABELS[shownState])}
        </span>
        <span className="line-clamp-2 min-w-0 flex-1" dir="auto">
          {item.prompt}
        </span>
      </div>
      <p className="truncate text-muted-foreground" dir="auto">
        {gt`After ${{ session: after }}, in ${{ place }}`}
      </p>
      {reason ? (
        <p className={cn("wrap-anywhere", STATE_CLASSES[shownState])} dir="auto">
          {reason}
        </p>
      ) : null}
      <div className="flex items-center gap-0.5">
        {canStart ? (
          <Button
            size="micro"
            variant="outline"
            disabled={queuePaused}
            onClick={() => rearmItem(item.id, { force: true })}
          >
            {unconfirmed ? gt`Send again` : gt`Start anyway`}
          </Button>
        ) : null}
        {item.state === "failed" || (item.state === "paused" && !unconfirmed) ? (
          <Button
            size="micro"
            variant="outline"
            onClick={() => rearmItem(item.id, { force: false })}
          >
            {gt`Retry`}
          </Button>
        ) : null}
        {mayHaveSession ? (
          <Button size="micro" variant="outline" onClick={() => onOpenSession(item)}>
            {gt`Open session`}
          </Button>
        ) : null}
        <span className="flex-1" />
        {canStart ? (
          <>
            <Button
              size="icon-micro"
              variant="ghost"
              aria-label={gt`Move up`}
              disabled={!canMoveQueueItem(items, index, -1)}
              onClick={() => moveItem(item.id, -1)}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              size="icon-micro"
              variant="ghost"
              aria-label={gt`Move down`}
              disabled={!canMoveQueueItem(items, index, 1)}
              onClick={() => moveItem(item.id, 1)}
            >
              <ArrowDownIcon />
            </Button>
          </>
        ) : null}
        <Button
          size="icon-micro"
          variant="ghost"
          aria-label={gt`Remove`}
          disabled={item.state === "starting"}
          onClick={() => removeItem(item.id)}
        >
          <Trash2Icon />
        </Button>
      </div>
    </li>
  );
}

interface FormState {
  readonly afterKind: QueueAfter["kind"];
  readonly afterKey: string | null;
  readonly targetKind: QueueTarget["kind"];
  readonly threadKey: string | null;
  readonly projectKey: string | null;
  readonly prompt: string;
}

const EMPTY_FORM: FormState = {
  afterKind: "previous",
  afterKey: null,
  targetKind: "project",
  threadKey: null,
  projectKey: null,
  prompt: "",
};

function AddItemForm({
  form,
  onChange,
}: {
  form: FormState;
  onChange: (change: Partial<FormState>) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const items = useSessionQueueStore((state) => state.items);
  const queuePaused = useSessionQueueStore((state) => state.paused);
  const environments = useAtomValue(environmentSummaries.identitiesAtom);
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const projects = useProjects();
  const projectTitles = new Map(
    projects.map((project) => [
      scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
      project.title,
    ]),
  );
  const sessionRows: ReadonlyArray<QueuePickerRow> = useQuietThreadShells()
    .filter((shell) => shell.archivedAt === null && sideThreadKindOf(shell.source) === null)
    .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .map((shell) => ({
      id: scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)),
      title: shell.title || gt`Untitled session`,
      detail:
        projectTitles.get(
          scopedProjectKey(scopeProjectRef(shell.environmentId, shell.projectId)),
        ) ?? "",
    }));
  const projectRows: ReadonlyArray<QueuePickerRow> = projects
    .filter((project) => project.archivedAt == null)
    .map((project) => ({
      id: scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
      title: project.title,
      detail:
        environments.find(({ environmentId }) => environmentId === project.environmentId)?.label ??
        "",
    }));

  // With an empty list there is no item above, so only a session can be waited for.
  const afterKind = items.length === 0 ? "thread" : form.afterKind;
  const afterRef = form.afterKey === null ? null : parseScopedThreadKey(form.afterKey);
  const after: QueueAfter | null =
    afterKind === "previous"
      ? { kind: "previous" }
      : afterRef === null
        ? null
        : {
            kind: "thread",
            ref: afterRef,
            title: sessionRows.find((row) => row.id === form.afterKey)?.title ?? "",
          };
  const last = items.at(-1);
  const waitedFor =
    after?.kind === "thread" ? after.ref : after && last ? queueItemSession(last) : null;
  const waitedShell = useQuietThreadShell(waitedFor);
  const decision =
    after === null
      ? null
      : decideAfter(items, items.length, after, {
          paused: queuePaused,
          isLive: (environmentId) => live.has(environmentId),
          thread: () => waitedShell,
          hasProject: () => true,
        });

  const threadRef = form.threadKey === null ? null : parseScopedThreadKey(form.threadKey);
  const projectRef = form.projectKey === null ? null : parseScopedProjectKey(form.projectKey);
  const target: QueueTarget | null =
    form.targetKind === "thread"
      ? threadRef && {
          kind: "thread",
          ref: threadRef,
          title: sessionRows.find((row) => row.id === form.threadKey)?.title ?? "",
        }
      : projectRef && {
          kind: "project",
          ...projectRef,
          title: projectRows.find((row) => row.id === form.projectKey)?.title ?? "",
        };
  const prompt = form.prompt.trim();
  const startsNow = decision?.type === "start" && !queuePaused;
  const submit = () => {
    if (after === null || target === null || prompt === "") return;
    addQueueItem({ prompt, after, target });
    onChange({ prompt: "", afterKind: "previous" });
  };
  const afterLabels = { previous: gt`the item above`, thread: gt`a session` };
  const targetLabels = { project: gt`a new session`, thread: gt`a session` };
  return (
    <div className="flex flex-col gap-2 border-t p-3 text-xs">
      <div className="flex items-center gap-2">
        <span className="w-10 shrink-0 text-muted-foreground">{gt`After`}</span>
        <Select
          value={afterKind}
          onValueChange={(value) => onChange({ afterKind: value as QueueAfter["kind"] })}
          disabled={items.length === 0}
        >
          <SelectTrigger size="xs" className="w-32 shrink-0" aria-label={gt`Start after`}>
            <SelectValue>{afterLabels[afterKind]}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="previous">{afterLabels.previous}</SelectItem>
            <SelectItem value="thread">{afterLabels.thread}</SelectItem>
          </SelectPopup>
        </Select>
        {afterKind === "thread" ? (
          <QueuePicker
            label={gt`Choose a session`}
            rows={sessionRows}
            value={form.afterKey}
            onChange={(afterKey) => onChange({ afterKey })}
          />
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <span className="w-10 shrink-0 text-muted-foreground">
          {gt({ context: "label before the session or project a task runs in" })`In`}
        </span>
        <Select
          value={form.targetKind}
          onValueChange={(value) => onChange({ targetKind: value as QueueTarget["kind"] })}
        >
          <SelectTrigger size="xs" className="w-32 shrink-0" aria-label={gt`Run in`}>
            <SelectValue>{targetLabels[form.targetKind]}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="project">{targetLabels.project}</SelectItem>
            <SelectItem value="thread">{targetLabels.thread}</SelectItem>
          </SelectPopup>
        </Select>
        {form.targetKind === "thread" ? (
          <QueuePicker
            key="thread"
            label={gt`Choose a session`}
            rows={sessionRows}
            value={form.threadKey}
            onChange={(threadKey) => onChange({ threadKey })}
          />
        ) : (
          <QueuePicker
            key="project"
            label={gt`Choose a project`}
            rows={projectRows}
            value={form.projectKey}
            onChange={(projectKey) => onChange({ projectKey })}
          />
        )}
      </div>
      <Textarea
        size="sm"
        rows={3}
        dir="auto"
        aria-label={gt`Prompt`}
        placeholder={gt`Prompt`}
        value={form.prompt}
        onChange={(event) => onChange({ prompt: event.target.value })}
      />
      {decision ? (
        <p className={startsNow ? "text-warning-foreground" : "text-muted-foreground"}>
          {decision.type === "start"
            ? queuePaused
              ? gt`Already finished. Starts when the queue resumes.`
              : gt`Already finished. Starts as soon as you add it.`
            : decision.type === "wait"
              ? m(WAIT_LABELS[decision.reason])
              : m(PAUSE_LABELS[decision.reason])}
        </p>
      ) : null}
      <Button
        size="xs"
        className="self-end"
        disabled={after === null || target === null || prompt === ""}
        onClick={submit}
      >
        {startsNow ? gt`Add and start` : gt`Add to queue`}
      </Button>
    </div>
  );
}

/** Tasks that start by themselves when an earlier session finishes. */
export function BoardQueue() {
  const gt = useGT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const items = useSessionQueueStore((state) => state.items);
  const paused = useSessionQueueStore((state) => state.paused);
  const decisions = useAtomValue(sessionQueueDecisionsAtom);
  const waiting = items.filter((item) => item.state !== "started").length;
  const needsUser = items.some(
    (item) =>
      item.state === "paused" || item.state === "failed" || isHeldForUser(decisions.get(item.id)),
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="xs" variant="ghost" />}>
        <ListOrderedIcon />
        {gt({ context: "tasks waiting to start" })`Queue`}
        {waiting > 0 ? (
          <span className={cn("font-mono", needsUser && "text-warning-foreground")}>{waiting}</span>
        ) : null}
      </PopoverTrigger>
      <PopoverPopup align="end" width="lg" padding="none">
        <div className="flex items-center gap-1 border-b px-3 py-2">
          <PopoverTitle className="flex-1">{gt`Session queue`}</PopoverTitle>
          {items.some((item) => item.state === "started") ? (
            <Button size="xs" variant="ghost" onClick={clearStarted}>
              {gt`Clear started`}
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="ghost"
            aria-pressed={paused}
            onClick={() => setQueuePaused(!paused)}
          >
            {paused ? <PlayIcon /> : <PauseIcon />}
            {paused ? gt`Resume all` : gt`Pause all`}
          </Button>
        </div>
        <p
          className={cn(
            "border-b px-3 py-1.5 text-xs",
            canRunSessionQueue ? "text-muted-foreground" : "text-warning-foreground",
          )}
        >
          {canRunSessionQueue
            ? gt`Tasks start only while Panes is open.`
            : gt`Tasks cannot start from this address. Open Panes on the desktop or over https.`}
        </p>
        <ul className="max-h-72 overflow-y-auto">
          {items.map((item, index) => (
            <QueueRow
              key={item.id}
              items={items}
              index={index}
              decision={decisions.get(item.id)}
              onOpenSession={(opened) => {
                setOpen(false);
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(queueItemSession(opened)),
                });
              }}
            />
          ))}
        </ul>
        <AddItemForm
          form={form}
          onChange={(change) => setForm((current) => ({ ...current, ...change }))}
        />
      </PopoverPopup>
    </Popover>
  );
}
