import { useAtomValue } from "@effect/atom-react";
import { Outlet } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  Maximize2Icon,
  Minimize2Icon,
  MinusIcon,
  PinIcon,
  PlusIcon,
  SquareArrowOutDownLeftIcon,
  SquareArrowOutUpRightIcon,
  XIcon,
} from "lucide-react";
import {
  Activity,
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveThreadLastVisitedAt, usePaneJumpHintsVisible } from "../components/Sidebar.logic";
import { resolveSidebarThreadStatus, TopStatusIcon } from "../components/sidebar/SidebarThreadRow";
import { useUiStateStore } from "../uiStateStore";
import { ThreadRouteView } from "../components/ThreadRouteView";
import { Button } from "../components/ui/button";
import { Popover, PopoverClose, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { SidebarInset } from "../components/ui/sidebar";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { shortcutLabelForCommand } from "../keybindings";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import { useQuietThreadShell } from "../state/entities";
import { primaryServerKeybindingsAtom } from "../state/server";
import { paneDropZone, setPaneDropHint, usePaneDropHint } from "./paneDrop";
import {
  listenForScreenDrops,
  screenDragHandlers,
  canPopOutPane,
  movePaneToMainWindow,
  popOutPane,
} from "./paneWindowActions";
import { SessionMetaButton } from "../sessionMeta/SessionMetaButton";
import { EmptyPaneLauncher } from "./EmptyPaneLauncher";
import { useFocusMode } from "./focusMode";
import { RightPanelDockContext } from "./rightPanelDock";
import { WorkspaceViewport } from "./WorkspaceViewport";
import {
  activeTab,
  isPanePinned,
  listPanes,
  PANE_COLORS,
  paneColorValue,
  minimizedPanes,
  paneRects,
  splitHandles,
  visibleRoot,
  zoomedPane,
  type PaneColor,
  type PaneDropZone,
  type PaneRect,
  type SplitHandle,
  type WorkspacePane,
  type WorkspaceTab,
} from "./workspaceLayout";
import { useWorkspaceLayoutStore } from "./workspaceLayoutStore";
import { isPaneWindow } from "./workspaceWindows";

function rectStyle(rect: Omit<PaneRect, "paneId">): CSSProperties {
  return {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  };
}

function SplitHandleView({
  handle,
  container,
}: {
  handle: SplitHandle;
  container: React.RefObject<HTMLDivElement | null>;
}) {
  const resizeSplit = useWorkspaceLayoutStore((state) => state.resizeSplit);
  const unshareSplit = useWorkspaceLayoutStore((state) => state.unshareSplit);
  const [dragging, setDragging] = useState(false);
  const row = handle.direction === "row";
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = container.current?.getBoundingClientRect();
    if (!box || event.button !== 0) return;
    event.preventDefault();
    // The pane just before the divider at the pointer says which side of a shared divider to move.
    const before = document
      .elementsFromPoint(event.clientX - (row ? 6 : 0), event.clientY - (row ? 0 : 6))
      .find((element) => element instanceof HTMLElement && element.dataset.workspacePane)
      ?.getAttribute("data-workspace-pane");
    const splitId = before ? unshareSplit(handle.splitId, before) : handle.splitId;
    const store = useWorkspaceLayoutStore.getState();
    const dragged =
      splitHandles(visibleRoot(activeTab(store))).find(
        (candidate) => candidate.splitId === splitId,
      ) ?? handle;
    setDragging(true);
    const onMove = (move: PointerEvent) => {
      const ratio = row
        ? (move.clientX - box.left - dragged.x * box.width) / (dragged.width * box.width)
        : (move.clientY - box.top - dragged.y * box.height) / (dragged.height * box.height);
      resizeSplit(dragged.splitId, ratio);
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };
  const style: CSSProperties = row
    ? {
        left: `${(handle.x + handle.width * handle.ratio) * 100}%`,
        top: `${handle.y * 100}%`,
        height: `${handle.height * 100}%`,
      }
    : {
        top: `${(handle.y + handle.height * handle.ratio) * 100}%`,
        left: `${handle.x * 100}%`,
        width: `${handle.width * 100}%`,
      };
  return (
    <div
      role="separator"
      aria-orientation={row ? "vertical" : "horizontal"}
      data-dragging={dragging || undefined}
      className={cn(
        "group/split absolute z-40 flex touch-none items-center justify-center",
        row
          ? "w-2 -translate-x-1/2 cursor-col-resize flex-col"
          : "h-2 -translate-y-1/2 cursor-row-resize",
      )}
      style={style}
      onPointerDown={onPointerDown}
      onDoubleClick={() => resizeSplit(handle.splitId, 0.5)}
    >
      <div
        className={cn(
          "bg-border transition-colors group-hover/split:bg-primary/70 group-data-dragging/split:bg-primary",
          row
            ? "h-full w-px group-hover/split:w-0.5 group-data-dragging/split:w-0.5"
            : "h-px w-full group-hover/split:h-0.5 group-data-dragging/split:h-0.5",
        )}
      />
      <div
        aria-hidden
        className={cn(
          "absolute rounded-full bg-muted-foreground/60 opacity-0 transition-opacity group-hover/split:opacity-100 group-data-dragging/split:bg-primary group-data-dragging/split:opacity-100",
          row ? "h-8 w-1" : "h-1 w-8",
        )}
      />
    </div>
  );
}

const ZONE_BOX: Record<PaneDropZone, string> = {
  left: "inset-y-0 left-0 w-1/2",
  right: "inset-y-0 right-0 w-1/2",
  up: "inset-x-0 top-0 h-1/2",
  down: "inset-x-0 bottom-0 h-1/2",
  center: "inset-0",
};

/** Where a dragged pane or sidebar thread would land, drawn over the pane under the pointer. */
export function PaneDropOverlay({ paneId }: { paneId: string }) {
  const hint = usePaneDropHint();
  if (hint?.paneId !== paneId) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-1 z-[47]">
      <div
        className={cn(
          "absolute border-2 border-primary bg-primary/15 transition-[inset,width,height] duration-100",
          ZONE_BOX[hint.zone],
        )}
      />
    </div>
  );
}

/** The whole header drags, title included; a press that never moves stays a click. */
function startsHeaderDrag(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    target.closest("[data-chat-header]") !== null &&
    target.closest(
      "[data-workspace-titlebar-controls], [data-pane-actions], input, textarea, [contenteditable]",
    ) === null
  );
}

function startsHeaderZoom(target: EventTarget): boolean {
  return startsHeaderDrag(target) && (target as Element).closest("button, a") === null;
}

const PANE_ACTION_WIDTH_REM = 1.625;

function PaneColorButton({ pane }: { pane: WorkspacePane }) {
  const gt = useGT();
  const setPaneColor = useWorkspaceLayoutStore((state) => state.setPaneColor);
  const names: Record<PaneColor, string> = {
    teal: gt`Teal`,
    amber: gt`Amber`,
    rose: gt`Rose`,
    violet: gt`Violet`,
    sky: gt`Sky`,
    lime: gt`Lime`,
    orange: gt`Orange`,
    stone: gt`Stone`,
  };
  return (
    <Popover>
      <PopoverTrigger
        aria-label={gt`Window color`}
        render={<Button variant="ghost-muted" size="icon-xs" />}
      >
        <span aria-hidden className="size-3" style={{ background: paneColorValue(pane.color) }} />
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="end">
        <div className="grid grid-cols-4 gap-1.5">
          {(Object.keys(PANE_COLORS) as PaneColor[]).map((color) => (
            <PopoverClose
              key={color}
              render={
                <button
                  type="button"
                  aria-label={names[color]}
                  aria-pressed={pane.color === color}
                  className="size-6 cursor-pointer ring-foreground ring-inset aria-pressed:ring-2"
                  style={{ background: PANE_COLORS[color] }}
                  onClick={() => setPaneColor(pane.id, color)}
                />
              }
            />
          ))}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

/** Reserve header space for the same actions that PaneActions renders. */
export function paneActionsWidth(
  pane: WorkspacePane,
  solo = false,
  minimizable = false,
): string | undefined {
  const count =
    2 +
    (solo ? 0 : 1) +
    (pane.target !== null ? 1 : 0) +
    (pane.target?.kind === "server" ? 1 : 0) +
    (minimizable ? 1 : 0) +
    (canPopOutPane(pane) ? 1 : 0) +
    (isPaneWindow && pane.target !== null ? 1 : 0);
  return `${count * PANE_ACTION_WIDTH_REM}rem`;
}

export function PaneActions({
  pane,
  zoomed = false,
  solo = false,
  minimizable = false,
}: {
  pane: WorkspacePane;
  zoomed?: boolean;
  /** Closing the only pane closes its screen. */
  solo?: boolean;
  /** Another pane stays on screen to take this one's space. */
  minimizable?: boolean;
}) {
  const gt = useGT();
  const closePane = useWorkspaceLayoutStore((state) => state.closePane);
  const minimizePane = useWorkspaceLayoutStore((state) => state.minimizePane);
  const toggleZoom = useWorkspaceLayoutStore((state) => state.toggleZoom);
  const togglePanePin = useWorkspaceLayoutStore((state) => state.togglePanePin);
  const pinned = useWorkspaceLayoutStore((state) => isPanePinned(activeTab(state), pane.id));
  const focusMode = useFocusMode((state) => state.enabled);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const closeShortcut = shortcutLabelForCommand(keybindings, "pane.close");
  const zoomShortcut = shortcutLabelForCommand(keybindings, "pane.zoom");
  const minimizeShortcut = shortcutLabelForCommand(keybindings, "pane.minimize");
  const popOutShortcut = shortcutLabelForCommand(keybindings, "pane.popOut");
  const moveBackShortcut = shortcutLabelForCommand(keybindings, "pane.moveToMainWindow");
  const zoomLabel = zoomed ? gt`Restore pane` : gt`Maximize pane`;
  const closeLabel = gt`Close pane`;
  const minimizeLabel = gt`Minimize pane`;
  const popOutLabel = gt`Move to new window`;
  const moveBackLabel = gt`Move back to main window`;
  const pinLabel = pinned ? gt`Unpin pane` : gt`Pin pane`;
  if (focusMode) return null;
  return (
    <div
      className="absolute top-0 right-0 z-[51] flex h-(--workspace-topbar-height) items-center gap-0.5 pr-1.5 [-webkit-app-region:no-drag]"
      data-pane-actions
    >
      {pane.target?.kind === "server" ? (
        <SessionMetaButton threadRef={pane.target.threadRef} />
      ) : null}
      <PaneColorButton pane={pane} />
      {pane.target !== null ? (
        <SharedTooltipTrigger
          label={pinned ? pinLabel : gt`Pin pane: threads you open go to another pane`}
          side="bottom"
          render={
            <Button
              variant={pinned ? "ghost" : "ghost-muted"}
              size="icon-xs"
              aria-label={pinLabel}
              aria-pressed={pinned}
              onClick={() => togglePanePin(pane.id)}
            >
              <PinIcon className={cn(pinned && "fill-current")} />
            </Button>
          }
        />
      ) : null}
      {isPaneWindow && pane.target !== null ? (
        <SharedTooltipTrigger
          label={moveBackShortcut ? `${moveBackLabel} (${moveBackShortcut})` : moveBackLabel}
          side="bottom"
          render={
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={moveBackLabel}
              onClick={() => void movePaneToMainWindow(pane.id)}
            >
              <SquareArrowOutDownLeftIcon />
            </Button>
          }
        />
      ) : null}
      {canPopOutPane(pane) ? (
        <SharedTooltipTrigger
          label={popOutShortcut ? `${popOutLabel} (${popOutShortcut})` : popOutLabel}
          side="bottom"
          render={
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={popOutLabel}
              onClick={() => void popOutPane(pane.id)}
            >
              <SquareArrowOutUpRightIcon />
            </Button>
          }
        />
      ) : null}
      {minimizable && !zoomed ? (
        <SharedTooltipTrigger
          label={minimizeShortcut ? `${minimizeLabel} (${minimizeShortcut})` : minimizeLabel}
          side="bottom"
          render={
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={minimizeLabel}
              onClick={() => minimizePane(pane.id)}
            >
              <MinusIcon />
            </Button>
          }
        />
      ) : null}
      {solo ? null : (
        <SharedTooltipTrigger
          label={zoomShortcut ? `${zoomLabel} (${zoomShortcut})` : zoomLabel}
          side="bottom"
          render={
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={zoomLabel}
              data-pane-zoom
              onClick={toggleZoom}
            >
              {zoomed ? <Minimize2Icon /> : <Maximize2Icon />}
            </Button>
          }
        />
      )}
      <SharedTooltipTrigger
        label={closeShortcut ? `${closeLabel} (${closeShortcut})` : closeLabel}
        side="bottom"
        render={
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label={closeLabel}
            onClick={() => closePane(pane.id)}
          >
            <XIcon />
          </Button>
        }
      />
    </div>
  );
}

function MinimizedPaneButton({ pane }: { pane: WorkspacePane }) {
  const gt = useGT();
  const pickWindow = useWorkspaceLayoutStore((state) => state.pickWindow);
  const target = pane.target;
  const shell = useQuietThreadShell(target?.kind === "server" ? target.threadRef : null);
  const title =
    target === null
      ? gt`Empty pane`
      : target.kind === "draft"
        ? gt`New thread`
        : (shell?.title ?? gt`Thread`);
  const threadKey = target?.kind === "server" ? scopedThreadKey(target.threadRef) : null;
  const localLastVisitedAt = useUiStateStore((state) =>
    threadKey === null ? undefined : state.threadLastVisitedAtById[threadKey],
  );
  // The sidebar's status, so a minimized agent shows when it works and when it has news.
  const topStatus =
    shell === null
      ? null
      : resolveSidebarThreadStatus(
          shell,
          resolveThreadLastVisitedAt(shell.lastVisitedAt, localLastVisitedAt),
          null,
          gt,
        ).topStatus;
  return (
    <button
      type="button"
      aria-label={
        topStatus
          ? gt`Restore ${{ title }}, ${{ status: topStatus.label }}`
          : gt`Restore ${{ title }}`
      }
      draggable
      onDragStart={(event) => startWindowDrag(event, pane.id)}
      onClick={() => pickWindow(pane.id)}
      className={cn(
        "flex max-w-64 min-w-0 shrink-0 items-center gap-2 border-r px-3 text-xs text-muted-foreground hover:bg-accent hover:text-foreground",
        topStatus?.icon === "done" && "text-foreground",
      )}
    >
      {topStatus ? <TopStatusIcon icon={topStatus.icon} className={topStatus.className} /> : null}
      <span className="truncate">{title}</span>
      <PlusIcon aria-hidden className="size-3.5 shrink-0" />
    </button>
  );
}

/** Minimized panes wait here; restoring one gives it back its place and size. */
function MinimizedPaneStrip({ panes }: { panes: readonly WorkspacePane[] }) {
  return (
    <div className="flex h-8 shrink-0 overflow-x-auto border-t bg-muted/40">
      {panes.map((pane) => (
        <MinimizedPaneButton key={pane.id} pane={pane} />
      ))}
    </div>
  );
}

function PaneContent({
  pane,
  focused,
  modalOpen,
  routeShowsThread,
}: {
  pane: WorkspacePane;
  focused: boolean;
  modalOpen: boolean;
  routeShowsThread: boolean;
}) {
  if (pane.target !== null) {
    return <ThreadRouteView target={pane.target} background={modalOpen} pane={{ focused }} />;
  }
  if (!focused || routeShowsThread) return <EmptyPaneLauncher />;
  return modalOpen ? <SidebarInset className="h-full" /> : <Outlet />;
}

const SCREEN_GAP_PX = 48;
const SCREEN_MOTION_MS = 120;
const OVERVIEW_PADDING_PX = 48;
const WINDOW_DRAG_TYPE = "application/x-t3-workspace-window";

/** Every screen side by side, shrunk to fit, with the active one where it would be in the row. */
function overviewPlacement(
  box: { width: number; height: number },
  count: number,
  activeIndex: number,
): { scale: number; transform: string } {
  const step = box.width + SCREEN_GAP_PX;
  const total = count * step - SCREEN_GAP_PX;
  const scale = Math.max(
    0.1,
    Math.min(
      0.45,
      (box.width - 2 * OVERVIEW_PADDING_PX) / total,
      (box.height - 3 * OVERVIEW_PADDING_PX) / box.height,
    ),
  );
  const x =
    Math.max(OVERVIEW_PADDING_PX, (box.width - total * scale) / 2) + scale * activeIndex * step;
  const y = Math.max(2 * OVERVIEW_PADDING_PX, (box.height - box.height * scale) / 2);
  return { scale, transform: `translate(${x}px, ${y}px) scale(${scale})` };
}

function startWindowDrag(event: DragEvent, paneId: string) {
  event.dataTransfer.setData(WINDOW_DRAG_TYPE, paneId);
  event.dataTransfer.effectAllowed = "move";
}

function windowDropHandlers(paneId: string) {
  const zone = (event: DragEvent) =>
    paneDropZone(event.currentTarget, paneId, { x: event.clientX, y: event.clientY });
  return {
    onDragOverCapture(event: DragEvent) {
      if (!event.dataTransfer.types.includes(WINDOW_DRAG_TYPE)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      setPaneDropHint(zone(event));
    },
    onDragLeaveCapture(event: DragEvent) {
      if (
        event.dataTransfer.types.includes(WINDOW_DRAG_TYPE) &&
        !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))
      )
        setPaneDropHint(null);
    },
    onDropCapture(event: DragEvent) {
      const source = event.dataTransfer.getData(WINDOW_DRAG_TYPE);
      if (!source) return;
      event.preventDefault();
      event.stopPropagation();
      setPaneDropHint(null);
      useWorkspaceLayoutStore.getState().dropPane(source, paneId, zone(event).zone);
    },
  };
}

function OverviewTitle({ pane }: { pane: WorkspacePane }) {
  const gt = useGT();
  const target = pane.target;
  const shell = useQuietThreadShell(target?.kind === "server" ? target.threadRef : null);
  return (
    <span className="flex size-full items-center justify-center border-2 border-(--pane-color) bg-muted/40 px-6">
      <span
        className="line-clamp-3 break-words font-medium"
        style={{ fontSize: "calc(0.75rem / var(--overview-scale))" }}
      >
        {target === null
          ? gt`Empty pane`
          : target.kind === "draft"
            ? gt`New thread`
            : (shell?.title ?? gt`Thread`)}
      </span>
    </span>
  );
}

function OverviewWindow({
  pane,
  rect,
  placeholder,
}: {
  placeholder: boolean;
  pane: WorkspacePane;
  rect: Omit<PaneRect, "paneId">;
}) {
  const gt = useGT();
  const pickWindow = useWorkspaceLayoutStore((state) => state.pickWindow);
  return (
    <button
      type="button"
      draggable
      aria-label={gt`Open window`}
      data-overview-window
      {...windowDropHandlers(pane.id)}
      className="absolute z-[60] cursor-pointer outline-none"
      style={{ ...rectStyle(rect), "--pane-color": paneColorValue(pane.color) } as CSSProperties}
      onClick={() => pickWindow(pane.id)}
      onDragStart={(event) => startWindowDrag(event, pane.id)}
    >
      {placeholder ? <OverviewTitle pane={pane} /> : null}
      <PaneDropOverlay paneId={pane.id} />
    </button>
  );
}

/** One screen's windows, each placed absolutely so a split or close never remounts the others. */
function WorkspaceScreen({
  tab,
  index,
  offset,
  cached,
  thumbnail,
  active,
  overview,
  focusMode,
  singleColumn,
  modalOpen,
  routeShowsThread,
  dockSlot,
  dockRow,
}: {
  tab: WorkspaceTab;
  index: number;
  /** Screens from the active one; the strip lays them out a screen and a gap apart. */
  offset: number;
  cached: boolean;
  thumbnail: string | undefined;
  active: boolean;
  overview: boolean;
  /** The focused window covers the others, as when zoomed, and the screen's zoom stays as it is. */
  focusMode: boolean;
  singleColumn: boolean;
  modalOpen: boolean;
  /** An empty focused pane shows the route's page, unless the route names a thread another pane shows. */
  routeShowsThread: boolean;
  dockSlot: HTMLDivElement | null;
  dockRow: HTMLDivElement | null;
}) {
  const gt = useGT();
  const container = useRef<HTMLDivElement>(null);
  const focusPane = useWorkspaceLayoutStore((state) => state.focusPane);
  const toggleZoom = useWorkspaceLayoutStore((state) => state.toggleZoom);
  const [draggingPaneId, setDraggingPaneId] = useState<string | null>(null);
  const hintsVisible = usePaneJumpHintsVisible(useAtomValue(primaryServerKeybindingsAtom));
  const closeTab = useWorkspaceLayoutStore((state) => state.closeTab);
  const screenTitle = gt`Screen ${{ number: index + 1 }}`;
  const interactive = active && !overview;
  const panes = listPanes(tab.root);
  const shown = visibleRoot(tab);
  const shownPanes = listPanes(shown);
  const rects = new Map(paneRects(shown).map((rect) => [rect.paneId, rect]));
  const zoomed = singleColumn ? null : focusMode ? tab.focusedPaneId : zoomedPane(tab);
  const handles = !interactive || singleColumn || zoomed !== null ? [] : splitHandles(shown);
  const showFocus = active && shownPanes.length > 1 && !singleColumn && zoomed === null;
  const showNumbers = interactive && !focusMode && hintsVisible && shownPanes.length > 1;
  const full = { x: 0, y: 0, width: 1, height: 1 };

  return (
    <div
      data-workspace-screen={tab.id}
      className="absolute inset-y-0 w-full"
      style={{ left: `calc(${offset} * (100% + ${SCREEN_GAP_PX}px))` }}
    >
      {overview ? (
        <div
          className={cn(
            "absolute bottom-full left-0 flex w-full items-center select-none font-medium whitespace-nowrap",
            active ? "text-primary" : "text-muted-foreground",
          )}
          style={{
            fontSize: "calc(0.875rem / var(--overview-scale))",
            paddingBottom: "calc(0.375rem / var(--overview-scale))",
          }}
        >
          <span
            {...screenDragHandlers(tab.id)}
            className="min-w-0 flex-1 cursor-grab truncate active:cursor-grabbing"
          >
            {screenTitle}
          </span>
          <button
            type="button"
            aria-label={gt`Close ${{ title: screenTitle }}`}
            style={{ width: "1.5em", height: "1.5em" }}
            className="flex cursor-pointer items-center justify-center rounded hover:bg-accent hover:text-foreground"
            onClick={() => closeTab(tab.id)}
          >
            <XIcon size="1em" />
          </button>
        </div>
      ) : null}
      <div
        ref={container}
        className={cn(
          "relative size-full bg-background",
          draggingPaneId !== null && "cursor-grabbing select-none",
        )}
      >
        {!active && thumbnail ? (
          <img
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 size-full"
            src={thumbnail}
          />
        ) : null}
        {/* A stable order, so moving a pane restyles it instead of moving its node and losing scroll. */}
        {panes
          .toSorted((a, b) => a.id.localeCompare(b.id))
          .map((pane) => {
            const focused = pane.id === tab.focusedPaneId;
            if (singleColumn && !focused) return null;
            const foreground = active && focused;
            const shownIndex = shownPanes.indexOf(pane);
            const hidden = shownIndex === -1 || (zoomed !== null && zoomed !== pane.id);
            const rect = singleColumn || zoomed === pane.id ? full : (rects.get(pane.id) ?? full);
            const minimizable = shownPanes.length > 1 && shownIndex !== -1;
            return (
              <Fragment key={pane.id}>
                {active || cached ? (
                  <Activity mode={active && !hidden ? "visible" : "hidden"}>
                    <WorkspaceViewport
                      splitPane
                      data-workspace-pane={pane.id}
                      data-focused={(showFocus && focused) || undefined}
                      className={cn(
                        "group/pane absolute",
                        // Keeps this pane's fixed titlebar controls under the focused pane's sheets.
                        !foreground && "isolate",
                        // Every window frames itself in its color; the focused one more strongly.
                        showFocus &&
                          "after:pointer-events-none after:absolute after:inset-0 after:z-[45] after:ring-1 after:ring-(--pane-color)/45 after:ring-inset after:content-['']",
                        showFocus && focused && "after:ring-2 after:ring-(--pane-color)",
                        draggingPaneId === pane.id && "opacity-50",
                      )}
                      style={
                        {
                          ...rectStyle(rect),
                          "--pane-color": paneColorValue(pane.color),
                          "--pane-actions-width":
                            interactive && !singleColumn
                              ? paneActionsWidth(pane, false, minimizable)
                              : undefined,
                        } as CSSProperties
                      }
                      inert={hidden || !interactive}
                      // Pointer only: a remounting pane refocuses its own composer, which is not a choice.
                      onPointerDownCapture={interactive ? () => focusPane(pane.id) : undefined}
                      {...(interactive ? windowDropHandlers(pane.id) : {})}
                      onPointerDown={(event) => {
                        if (!interactive || !(event.target instanceof Element)) return;
                        const header = event.target.closest<HTMLElement>("[data-chat-header]");
                        if (header) header.draggable = startsHeaderDrag(event.target);
                      }}
                      onDragStart={(event) => {
                        if (
                          !interactive ||
                          !(event.target instanceof HTMLElement) ||
                          !event.target.matches("[data-chat-header]")
                        )
                          return;
                        startWindowDrag(event, pane.id);
                        setDraggingPaneId(pane.id);
                      }}
                      onDragEnd={(event) => {
                        if (draggingPaneId !== pane.id) return;
                        setDraggingPaneId(null);
                        setPaneDropHint(null);
                        if (
                          event.dataTransfer.dropEffect === "none" &&
                          (event.clientX < 0 ||
                            event.clientY < 0 ||
                            event.clientX >= window.innerWidth ||
                            event.clientY >= window.innerHeight)
                        ) {
                          void popOutPane(pane.id, { x: event.screenX, y: event.screenY });
                        }
                      }}
                      onDoubleClick={(event) => {
                        if (interactive && !singleColumn && startsHeaderZoom(event.target)) {
                          toggleZoom();
                        }
                      }}
                    >
                      {interactive && !singleColumn ? (
                        <PaneActions
                          pane={pane}
                          zoomed={zoomed === pane.id}
                          minimizable={minimizable}
                        />
                      ) : null}
                      {showNumbers && !hidden && shownIndex < 9 ? (
                        <span className="pointer-events-none absolute top-1.5 left-1.5 z-50 bg-primary px-1 text-2xs leading-4 font-medium text-primary-foreground tabular-nums">
                          {shownIndex + 1}
                        </span>
                      ) : null}
                      <RightPanelDockContext
                        value={{
                          paneId: pane.id,
                          focused: foreground,
                          slot: active && !singleColumn ? dockSlot : null,
                          row: dockRow,
                        }}
                      >
                        <PaneContent
                          pane={pane}
                          focused={foreground}
                          modalOpen={modalOpen}
                          routeShowsThread={routeShowsThread}
                        />
                      </RightPanelDockContext>
                      {interactive ? <PaneDropOverlay paneId={pane.id} /> : null}
                    </WorkspaceViewport>
                  </Activity>
                ) : null}
                {overview && !hidden ? (
                  <OverviewWindow pane={pane} rect={rect} placeholder={!active && !thumbnail} />
                ) : null}
              </Fragment>
            );
          })}
        {handles.map((handle) => (
          <SplitHandleView key={handle.splitId} handle={handle} container={container} />
        ))}
      </div>
    </div>
  );
}

// Capture once after a layout settles. Previews stay in this renderer and expire when their layout changes.
function useScreenThumbnails(
  stage: React.RefObject<HTMLDivElement | null>,
  tab: WorkspaceTab,
  enabled: boolean,
) {
  const [images, setImages] = useState(new Map<string, string>());
  const key = JSON.stringify(tab);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- request a scaled compositor frame only for the visible workspace
  useEffect(() => {
    const capture = window.desktopBridge?.captureScreenThumbnail;
    if (!enabled || !capture) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const rect = stage.current?.getBoundingClientRect();
      if (!rect || document.hidden || document.querySelector('[aria-modal="true"],[role="menu"]'))
        return;
      const { x, y, width, height } = rect;
      void capture({ x, y, width, height })
        .then((image) => {
          if (cancelled || !image) return;
          setImages((previous) => {
            const next = new Map(previous);
            next.delete(key);
            next.set(key, image);
            if (next.size > 12) next.delete(next.keys().next().value!);
            return next;
          });
        })
        .catch(() => undefined);
    }, 650);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, key, stage]);
  return images;
}

export function WorkspacePanes({
  modalOpen,
  routeShowsThread,
}: {
  modalOpen: boolean;
  routeShowsThread: boolean;
}) {
  const tabs = useWorkspaceLayoutStore((state) => state.tabs);
  const activeTabId = useWorkspaceLayoutStore((state) => state.activeTabId);
  const overview = useWorkspaceLayoutStore((state) => state.overview);
  const setOverview = useWorkspaceLayoutStore((state) => state.setOverview);
  const singleColumn = useMediaQuery("max-sm");
  const [dockSlot, setDockSlot] = useState<HTMLDivElement | null>(null);
  const [dockRow, setDockRow] = useState<HTMLDivElement | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const activeIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === activeTabId),
  );
  const showOverview = overview && !singleColumn && !modalOpen && box.width > 0;
  const focusMode = useFocusMode((state) => state.enabled) && !showOverview;
  const placement = showOverview ? overviewPlacement(box, tabs.length, activeIndex) : null;

  const thumbnails = useScreenThumbnails(
    stage,
    tabs[activeIndex]!,
    !overview && !focusMode && !singleColumn && !modalOpen,
  );
  const [recent, setRecent] = useState({ current: activeTabId, previous: null as string | null });
  if (recent.current !== activeTabId) setRecent({ current: activeTabId, previous: recent.current });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- accepts native screen drags from another workspace window
  useEffect(listenForScreenDrops, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the stage, which sizes the overview
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const update = () =>
      setBox((current) =>
        current.width === element.clientWidth && current.height === element.clientHeight
          ? current
          : { width: element.clientWidth, height: element.clientHeight },
      );
    update();
    return observeResize(element, update);
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape leaves the overview from anywhere in the window
  useEffect(() => {
    if (!showOverview) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOverview(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [showOverview, setOverview]);

  const previous = useRef({ index: activeIndex, overview: showOverview });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- slides the strip between screens and zooms it into and out of the overview
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { index: activeIndex, overview: showOverview };
    const element = strip.current;
    const zoomedOut = overviewPlacement(box, tabs.length, activeIndex).transform;
    const frames =
      !element || box.width === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? null
        : before.overview !== showOverview
          ? showOverview
            ? ["none", zoomedOut]
            : [zoomedOut, "none"]
          : !showOverview && Math.abs(before.index - activeIndex) === 1
            ? [
                `translateX(${(activeIndex - before.index) * (box.width + SCREEN_GAP_PX)}px)`,
                "none",
              ]
            : null;
    if (!element || frames === null) return;
    const animation = element.animate(
      frames.map((transform) => ({ transform })),
      { duration: SCREEN_MOTION_MS, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
    );
    return () => animation.cancel();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the stage size and screen count are read at the moment of the change
  }, [activeIndex, showOverview]);

  const minimized = showOverview
    ? tabs.flatMap(minimizedPanes)
    : minimizedPanes(tabs[activeIndex]!);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={setDockRow} className="relative flex min-h-0 min-w-0 flex-1">
        <div
          ref={stage}
          data-workspace-overview={showOverview || undefined}
          className={cn(
            // Isolated, so window rings and buttons stay under the docked panel.
            "relative isolate min-h-0 min-w-0 flex-1 overflow-hidden",
            showOverview && "bg-sidebar",
          )}
        >
          {showOverview ? (
            <p className="absolute top-3 left-4 z-10 text-xs text-muted-foreground">
              <T>
                All windows. Click one to open it, drag one onto another to swap them, or press
                Escape to go back.
              </T>
            </p>
          ) : null}
          <div
            ref={strip}
            className={cn(
              "absolute inset-0 origin-top-left",
              // Titlebar controls are fixed to the window; in the shrunk row they would float loose.
              showOverview && "[&_.fixed]:hidden",
            )}
            style={
              placement
                ? ({
                    transform: placement.transform,
                    "--overview-scale": placement.scale,
                  } as CSSProperties)
                : undefined
            }
          >
            {tabs.map((tab, index) =>
              showOverview || tab.id === activeTabId || tab.id === recent.previous ? (
                <WorkspaceScreen
                  key={tab.id}
                  tab={tab}
                  index={index}
                  offset={index - activeIndex}
                  active={tab.id === activeTabId}
                  cached={tab.id === recent.previous}
                  thumbnail={
                    tab.id === activeTabId ? undefined : thumbnails.get(JSON.stringify(tab))
                  }
                  overview={showOverview}
                  focusMode={focusMode}
                  singleColumn={singleColumn}
                  modalOpen={modalOpen}
                  routeShowsThread={routeShowsThread}
                  dockSlot={dockSlot}
                  dockRow={dockRow}
                />
              ) : null,
            )}
          </div>
        </div>
        {/* The panel lies over the windows instead of narrowing every one of them. */}
        <div
          ref={setDockSlot}
          className={cn(
            "absolute inset-y-0 right-0 z-30 flex min-h-0 shadow-2xl empty:hidden",
            showOverview && "hidden",
          )}
          data-right-panel-dock
        />
      </div>
      {minimized.length > 0 && !focusMode ? <MinimizedPaneStrip panes={minimized} /> : null}
    </div>
  );
}
