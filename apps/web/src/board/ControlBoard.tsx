import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { MonitorUpIcon, XIcon } from "lucide-react";
import { Fragment, useState } from "react";

import { useSnoozeWakeClock } from "../components/Sidebar.logic";
import { Button } from "../components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { toastManager } from "../components/ui/toast";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useSidebarProjectGroups } from "../hooks/useSidebarProjectGroups";
import { cn } from "../lib/utils";
import { RemoteHealthStrip } from "../remoteHealth/RemoteHealthStrip";
import { BoardQueue } from "../sessionQueue/BoardQueue";
import { ManagerSessionButton } from "../sessionQueue/ManagerSessionButton";
import { useDelegatedUnderParent, useQuietThreadShells } from "../state/entities";
import { useEnvironmentIdentities } from "../state/environments";
import { useUiStateStore } from "../uiStateStore";
import { isBoardWindow, openBoardWindow } from "../workspace/workspaceWindows";
import { BOARD_COLUMNS, type BoardCardData, type BoardColumn, buildBoard } from "./board.logic";
import { BoardCard } from "./BoardCard";
import { attachBoardKeyboard } from "./boardKeyboard";
import { useBoardStore } from "./boardStore";
import { type BoardActions, useBoardActions } from "./useBoardActions";

// The sidebar's own record of which session is nested under which.
const PARENTS_KEY = "panes.sessionParents.v1";
const parentSchema = Schema.Record(Schema.String, Schema.String);
const NO_PARENTS: Readonly<Record<string, string>> = {};

const PAGE_SIZE = 40;
const GROW_AT_PX = 600;
const ALL_PROJECTS = "";

interface CardLabels {
  readonly projectByKey: ReadonlyMap<string, { readonly key: string; readonly name: string }>;
  /** Empty while there is only one environment. */
  readonly environmentLabelById: ReadonlyMap<EnvironmentId, string>;
}

const projectOf = ({ main: { shell } }: BoardCardData, labels: CardLabels) =>
  labels.projectByKey.get(`${shell.environmentId}:${shell.projectId}`);

/** Each project's cards together, projects in the order of their first card. */
function orderByProject(cards: readonly BoardCardData[], labels: CardLabels): BoardCardData[] {
  const byProject = new Map<string | undefined, BoardCardData[]>();
  for (const card of cards) {
    const key = projectOf(card, labels)?.key;
    const group = byProject.get(key);
    if (group) group.push(card);
    else byProject.set(key, [card]);
  }
  return [...byProject.values()].flat();
}

function BoardColumnView({
  title,
  cards,
  grouped,
  labels,
  actions,
  now,
}: {
  title: string;
  cards: readonly BoardCardData[];
  grouped: boolean;
  labels: CardLabels;
  actions: BoardActions;
  now: string;
}) {
  const gt = useGT();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = (grouped ? orderByProject(cards, labels) : cards).slice(0, limit);
  const more = cards.length > limit;
  return (
    <section
      data-board-column
      aria-label={title}
      className="flex min-w-64 flex-1 flex-col border-r last:border-r-0"
    >
      <h2 className="flex h-7 shrink-0 items-center gap-2 border-b px-3 font-mono text-xs">
        {title}
        <span className="text-muted-foreground tabular-nums">{cards.length}</span>
      </h2>
      <div
        className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-1.5"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          if (more && scrollHeight - scrollTop - clientHeight < GROW_AT_PX) {
            setLimit(limit + PAGE_SIZE);
          }
        }}
      >
        {shown.map((card, index) => {
          const { shell } = card.main;
          const project = projectOf(card, labels);
          const previous = shown[index - 1];
          const startsProject =
            grouped &&
            (previous === undefined || projectOf(previous, labels)?.key !== project?.key);
          return (
            <Fragment key={card.main.key}>
              {startsProject ? (
                <h3 className="shrink-0 truncate px-1 pt-1 font-mono text-2xs text-muted-foreground">
                  {project?.name}
                </h3>
              ) : null}
              <BoardCard
                card={card}
                projectName={grouped ? null : (project?.name ?? null)}
                environmentLabel={labels.environmentLabelById.get(shell.environmentId) ?? null}
                actions={actions}
                now={now}
              />
            </Fragment>
          );
        })}
        {more ? (
          <Button size="xs" variant="ghost-muted" onClick={() => setLimit(limit + PAGE_SIZE)}>
            {gt`Show more`}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function BoardHeader({
  projects,
  projectKey,
}: {
  projects: ReadonlyArray<{ readonly projectKey: string; readonly displayName: string }>;
  projectKey: string | null;
}) {
  const gt = useGT();
  const grouped = useBoardStore((state) => state.groupByProject);
  const setGrouped = useBoardStore((state) => state.setGroupByProject);
  const setProjectKey = useBoardStore((state) => state.setProjectKey);
  const setOpen = useBoardStore((state) => state.setOpen);
  const allProjects = gt`All projects`;
  const openOnOtherMonitor = async () => {
    if (await openBoardWindow().catch(() => false)) setOpen(false);
    else toastManager.add({ type: "error", title: gt`Could not open a new window.` });
  };
  return (
    <header className="flex h-9 shrink-0 items-center gap-2 border-b bg-muted/40 px-3">
      <h1 className="shrink-0 font-mono text-xs font-bold">{gt`Control board`}</h1>
      <div className="flex shrink-0 items-center">
        <Select
          value={projectKey ?? ALL_PROJECTS}
          onValueChange={(value) => setProjectKey(value || null)}
        >
          <SelectTrigger size="xs" variant="ghost" aria-label={gt`Filter by project`}>
            <SelectValue>
              {projects.find((project) => project.projectKey === projectKey)?.displayName ??
                allProjects}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value={ALL_PROJECTS}>{allProjects}</SelectItem>
            {projects.map((project) => (
              <SelectItem key={project.projectKey} value={project.projectKey}>
                {project.displayName}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
      <Button
        size="xs"
        variant={grouped ? "secondary" : "ghost-muted"}
        aria-pressed={grouped}
        onClick={() => setGrouped(!grouped)}
      >
        {gt`By project`}
      </Button>
      <BoardQueue />
      <ManagerSessionButton />
      <div className="flex min-w-0 flex-1 justify-end overflow-hidden">
        <RemoteHealthStrip />
      </div>
      {isBoardWindow ? null : (
        <SharedTooltipTrigger
          label={gt`Open on other monitor`}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Open on other monitor`}
              onClick={() => void openOnOtherMonitor()}
            >
              <MonitorUpIcon />
            </Button>
          }
        />
      )}
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Close control board`}
        onClick={() => (isBoardWindow ? window.close() : setOpen(false))}
      >
        <XIcon />
      </Button>
    </header>
  );
}

function OpenBoard() {
  const gt = useGT();
  const shells = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const projectGroups = useSidebarProjectGroups();
  const environments = useEnvironmentIdentities();
  const lastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const [parents] = useLocalStorage(PARENTS_KEY, NO_PARENTS, parentSchema);
  const grouped = useBoardStore((state) => state.groupByProject);
  const storedProjectKey = useBoardStore((state) => state.projectKey);
  const dragging = useBoardStore((state) => state.dragging);
  const now = new Date(useSnoozeWakeClock(shells)).toISOString();
  const actions = useBoardActions();

  // A stored project that is gone, or not loaded yet, shows them all.
  const project = projectGroups.find((group) => group.projectKey === storedProjectKey);
  const board = buildBoard({
    shells,
    delegatedUnderParent,
    parents,
    scopedProjectKeys: project
      ? new Set(project.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`))
      : null,
    lastVisitedAtById,
    now,
  });
  const labels: CardLabels = {
    projectByKey: new Map(
      projectGroups.flatMap((group) =>
        group.memberProjectRefs.map(
          (ref) =>
            [
              `${ref.environmentId}:${ref.projectId}`,
              { key: group.projectKey, name: group.displayName },
            ] as const,
        ),
      ),
    ),
    environmentLabelById: new Map(
      environments.length > 1
        ? environments.map(({ environmentId, label }) => [environmentId, label] as const)
        : [],
    ),
  };
  const titles: Record<BoardColumn, string> = {
    needs: gt`Needs you`,
    working: gt({ context: "sessions at work" })`Working`,
    finished: gt`Finished, not seen`,
    idle: gt({ context: "sessions with nothing going on" })`Idle`,
  };
  return (
    <div
      ref={attachBoardKeyboard}
      role="region"
      aria-label={gt`Control board`}
      tabIndex={-1}
      className={cn(
        "absolute inset-0 z-[49] flex flex-col bg-background outline-none [-webkit-app-region:no-drag]",
        dragging && "invisible",
      )}
    >
      <BoardHeader
        projects={pickableProjectGroups(projectGroups)}
        projectKey={project?.projectKey ?? null}
      />
      <div className="flex min-h-0 flex-1 overflow-x-auto">
        {BOARD_COLUMNS.map((column) => (
          <BoardColumnView
            key={column}
            title={titles[column]}
            cards={board[column]}
            grouped={grouped}
            labels={labels}
            actions={actions}
            now={now}
          />
        ))}
      </div>
    </div>
  );
}

/** Every session in every project and environment, by who needs the user. Closed, it subscribes to nothing. */
export function ControlBoard() {
  const open = useBoardStore((state) => state.open);
  return open ? <OpenBoard /> : null;
}
