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
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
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
import { paneDropAt, setPaneDropHint, usePaneDropHint } from "./paneDrop";
import { canPopOutPane, movePaneToMainWindow, popOutPane } from "./paneWindowActions";
import { EmptyPaneLauncher } from "./EmptyPaneLauncher";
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

const HEADER_DRAG_DISTANCE = 6;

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

/** The release that ends a drag must not also click the title it started on. */
function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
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

/** The header's reserved width; a lone pane has only the window buttons. */
export function paneActionsWidth(
  pane: WorkspacePane,
  solo = false,
  minimizable = false,
): string | undefined {
  const count =
    1 +
    (solo ? 0 : 2) +
    (pane.target !== null ? 1 : 0) +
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
  /** A tab's only pane: it can change windows but has nothing to maximize or close. */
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
  return (
    <div
      className="absolute top-0 right-0 z-[51] flex h-(--workspace-topbar-height) items-center gap-0.5 pr-1.5 [-webkit-app-region:no-drag]"
      data-pane-actions
    >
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
        <>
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
        </>
      )}
    </div>
  );
}

function MinimizedPaneButton({ pane }: { pane: WorkspacePane }) {
  const gt = useGT();
  const focusPane = useWorkspaceLayoutStore((state) => state.focusPane);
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
      onClick={() => focusPane(pane.id)}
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
const SCREEN_MOTION_MS = 260;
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

/** In the overview a window is a button: click opens it, dragging it onto another trades their slots. */
function OverviewWindow({ pane, rect }: { pane: WorkspacePane; rect: Omit<PaneRect, "paneId"> }) {
  const gt = useGT();
  const pickWindow = useWorkspaceLayoutStore((state) => state.pickWindow);
  const swapWindows = useWorkspaceLayoutStore((state) => state.swapWindows);
  const [dropTarget, setDropTarget] = useState(false);
  return (
    <button
      type="button"
      draggable
      aria-label={gt`Open window`}
      data-overview-window
      data-drop-target={dropTarget || undefined}
      className="absolute z-[60] cursor-pointer outline-none data-drop-target:bg-primary/15"
      style={{ ...rectStyle(rect), "--pane-color": paneColorValue(pane.color) } as CSSProperties}
      onClick={() => pickWindow(pane.id)}
      onDragStart={(event) => {
        event.dataTransfer.setData(WINDOW_DRAG_TYPE, pane.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(WINDOW_DRAG_TYPE)) return;
        event.preventDefault();
        setDropTarget(true);
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={(event) => {
        setDropTarget(false);
        const paneId = event.dataTransfer.getData(WINDOW_DRAG_TYPE);
        if (paneId) swapWindows(paneId, pane.id);
      }}
    />
  );
}

/** One screen's windows, each placed absolutely so a split or close never remounts the others. */
function WorkspaceScreen({
  tab,
  index,
  offset,
  active,
  overview,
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
  active: boolean;
  overview: boolean;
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
  const dropPane = useWorkspaceLayoutStore((state) => state.dropPane);
  const toggleZoom = useWorkspaceLayoutStore((state) => state.toggleZoom);
  const [draggingPaneId, setDraggingPaneId] = useState<string | null>(null);
  const hintsVisible = usePaneJumpHintsVisible(useAtomValue(primaryServerKeybindingsAtom));
  const interactive = active && !overview;
  const panes = listPanes(tab.root);
  const shown = visibleRoot(tab);
  const shownPanes = listPanes(shown);
  const rects = new Map(paneRects(shown).map((rect) => [rect.paneId, rect]));
  const zoomed = singleColumn ? null : zoomedPane(tab);
  const handles = !interactive || singleColumn || zoomed !== null ? [] : splitHandles(shown);
  const showFocus = active && shownPanes.length > 1 && !singleColumn && zoomed === null;
  const showNumbers = interactive && hintsVisible && shownPanes.length > 1;
  const full = { x: 0, y: 0, width: 1, height: 1 };

  /**
   * A pane's header drags it like a window: drop it beside another pane's edge, or on it to swap.
   * Dropped outside the app, it opens in its own window there, such as on another monitor.
   */
  const onHeaderPointerDown = (paneId: string, event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || shownPanes.length < 2 || !startsHeaderDrag(event.target)) return;
    const origin = { x: event.clientX, y: event.clientY };
    let dragging = false;
    const onMove = (move: PointerEvent) => {
      const point = { x: move.clientX, y: move.clientY };
      if (!dragging) {
        if (Math.hypot(point.x - origin.x, point.y - origin.y) < HEADER_DRAG_DISTANCE) return;
        dragging = true;
        setDraggingPaneId(paneId);
      }
      move.preventDefault();
      setPaneDropHint(paneDropAt(point, paneId));
    };
    const finish = (end: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      if (!dragging) return;
      swallowNextClick();
      const outside =
        end.clientX < 0 ||
        end.clientY < 0 ||
        end.clientX >= window.innerWidth ||
        end.clientY >= window.innerHeight;
      const drop =
        end.type === "pointerup" && !outside
          ? paneDropAt({ x: end.clientX, y: end.clientY }, paneId)
          : null;
      setPaneDropHint(null);
      setDraggingPaneId(null);
      if (drop) dropPane(paneId, drop.paneId, drop.zone);
      if (end.type === "pointerup" && outside) {
        void popOutPane(paneId, { x: end.screenX, y: end.screenY });
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  return (
    <div
      data-workspace-screen={tab.id}
      className="absolute inset-y-0 w-full"
      style={{ left: `calc(${offset} * (100% + ${SCREEN_GAP_PX}px))` }}
    >
      {overview ? (
        <div
          className={cn(
            "absolute bottom-full left-0 font-medium whitespace-nowrap",
            active ? "text-primary" : "text-muted-foreground",
          )}
          style={{
            fontSize: "calc(0.875rem / var(--overview-scale))",
            paddingBottom: "calc(0.375rem / var(--overview-scale))",
          }}
        >
          {gt`Screen ${{ number: index + 1 }}`}
        </div>
      ) : null}
      <div
        ref={container}
        className={cn(
          "relative size-full bg-background",
          draggingPaneId !== null && "cursor-grabbing select-none",
        )}
      >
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
                <WorkspaceViewport
                  splitPane
                  data-workspace-pane={pane.id}
                  data-focused={(showFocus && focused) || undefined}
                  className={cn(
                    "group/pane absolute",
                    // Keeps this pane's fixed titlebar controls under the focused pane's sheets.
                    !foreground && "isolate",
                    hidden && "invisible",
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
                  onPointerDown={
                    interactive ? (event) => onHeaderPointerDown(pane.id, event) : undefined
                  }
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
                {overview && !hidden ? <OverviewWindow pane={pane} rect={rect} /> : null}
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

/**
 * The screens in a row: the active one fills the stage and a swipe slides the next one in. The
 * overview shrinks the whole row so every window shows at once. Screens off the stage stay
 * unmounted, since every window renders a live thread.
 */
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
  const placement = showOverview ? overviewPlacement(box, tabs.length, activeIndex) : null;

  // The screen being left, and every screen after the overview closes, stay mounted while they move.
  const [motion, setMotion] = useState({
    activeTabId,
    overview: showOverview,
    trailTabId: null as string | null,
    keepAll: false,
  });
  if (motion.activeTabId !== activeTabId || motion.overview !== showOverview) {
    setMotion({
      activeTabId,
      overview: showOverview,
      trailTabId: motion.activeTabId !== activeTabId ? motion.activeTabId : motion.trailTabId,
      keepAll: motion.overview && !showOverview,
    });
  }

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
  const running = useRef<Animation | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- slides the strip between screens and zooms it into and out of the overview
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { index: activeIndex, overview: showOverview };
    const element = strip.current;
    // Unmounts the screens left behind once the latest move has finished.
    const settle = (animation: Animation | null) => {
      if (running.current !== animation) return;
      running.current = null;
      setMotion((current) =>
        current.trailTabId === null && !current.keepAll
          ? current
          : { ...current, trailTabId: null, keepAll: false },
      );
    };
    const zoomedOut = overviewPlacement(box, tabs.length, activeIndex).transform;
    const frames =
      !element || box.width === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? null
        : before.overview !== showOverview
          ? showOverview
            ? ["none", zoomedOut]
            : [zoomedOut, "none"]
          : !showOverview && before.index !== activeIndex
            ? [
                `translateX(${(activeIndex - before.index) * (box.width + SCREEN_GAP_PX)}px)`,
                "none",
              ]
            : null;
    if (!element || frames === null) {
      running.current = null;
      settle(null);
      return;
    }
    const animation = element.animate(
      frames.map((transform) => ({ transform })),
      { duration: SCREEN_MOTION_MS, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
    );
    running.current = animation;
    animation.finished.then(
      () => settle(animation),
      () => settle(animation),
    );
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the stage size and screen count are read at the moment of the change
  }, [activeIndex, showOverview]);

  const minimized = minimizedPanes(tabs[activeIndex]!);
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
              showOverview ||
              motion.keepAll ||
              tab.id === activeTabId ||
              tab.id === motion.trailTabId ? (
                <WorkspaceScreen
                  key={tab.id}
                  tab={tab}
                  index={index}
                  offset={index - activeIndex}
                  active={tab.id === activeTabId}
                  overview={showOverview}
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
      {minimized.length > 0 && !showOverview ? <MinimizedPaneStrip panes={minimized} /> : null}
    </div>
  );
}
