import { useAtomValue } from "@effect/atom-react";
import { Outlet } from "@tanstack/react-router";
import { useGT } from "gt-react";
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
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { usePaneJumpHintsVisible } from "../components/Sidebar.logic";
import { ThreadRouteView } from "../components/ThreadRouteView";
import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { SidebarInset } from "../components/ui/sidebar";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { shortcutLabelForCommand } from "../keybindings";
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
  minimizedPanes,
  paneRects,
  splitHandles,
  visibleRoot,
  zoomedPane,
  type PaneDropZone,
  type PaneRect,
  type SplitHandle,
  type WorkspacePane,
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

/** The header's reserved width; a lone pane has only the window buttons. */
export function paneActionsWidth(
  pane: WorkspacePane,
  solo = false,
  minimizable = false,
): string | undefined {
  const count =
    (solo ? 0 : 2) +
    (pane.target !== null ? 1 : 0) +
    (minimizable ? 1 : 0) +
    (canPopOutPane(pane) ? 1 : 0) +
    (isPaneWindow && pane.target !== null ? 1 : 0);
  return count === 0 ? undefined : `${count * PANE_ACTION_WIDTH_REM}rem`;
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
  return (
    <button
      type="button"
      aria-label={gt`Restore ${{ title }}`}
      onClick={() => focusPane(pane.id)}
      className="flex max-w-64 min-w-0 shrink-0 items-center gap-2 border-r px-3 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
    >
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

/** The active tab's panes, each placed absolutely so a split or close never remounts the others. */
export function WorkspacePanes({
  modalOpen,
  routeShowsThread,
}: {
  modalOpen: boolean;
  /** An empty focused pane shows the route's page, unless the route names a thread another pane shows. */
  routeShowsThread: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const tab = useWorkspaceLayoutStore(activeTab);
  const focusPane = useWorkspaceLayoutStore((state) => state.focusPane);
  const dropPane = useWorkspaceLayoutStore((state) => state.dropPane);
  const toggleZoom = useWorkspaceLayoutStore((state) => state.toggleZoom);
  const [draggingPaneId, setDraggingPaneId] = useState<string | null>(null);
  const [dockSlot, setDockSlot] = useState<HTMLDivElement | null>(null);
  const [dockRow, setDockRow] = useState<HTMLDivElement | null>(null);
  const singleColumn = useMediaQuery("max-sm");
  const panes = listPanes(tab.root);
  const shown = visibleRoot(tab);
  const shownPanes = listPanes(shown);
  const minimized = minimizedPanes(tab);
  const rects = new Map(paneRects(shown).map((rect) => [rect.paneId, rect]));
  const zoomed = singleColumn ? null : zoomedPane(tab);
  const handles = singleColumn || zoomed !== null ? [] : splitHandles(shown);
  const showFocus = shownPanes.length > 1 && !singleColumn && zoomed === null;
  const showNumbers =
    usePaneJumpHintsVisible(useAtomValue(primaryServerKeybindingsAtom)) && shownPanes.length > 1;
  const full = { x: 0, y: 0, width: 1, height: 1 };

  /** A pane's header drags it like a window: drop it beside another pane's edge, or on it to swap. */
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
      const drop =
        end.type === "pointerup" ? paneDropAt({ x: end.clientX, y: end.clientY }, paneId) : null;
      setPaneDropHint(null);
      setDraggingPaneId(null);
      if (drop) dropPane(paneId, drop.paneId, drop.zone);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={setDockRow} className="flex min-h-0 min-w-0 flex-1">
        <div
          ref={container}
          className={cn(
            "relative min-h-0 min-w-0 flex-1",
            draggingPaneId !== null && "cursor-grabbing select-none",
          )}
        >
          {/* A stable order, so moving a pane restyles it instead of moving its node and losing scroll. */}
          {panes
            .toSorted((a, b) => a.id.localeCompare(b.id))
            .map((pane) => {
              const focused = pane.id === tab.focusedPaneId;
              if (singleColumn && !focused) return null;
              const shownIndex = shownPanes.indexOf(pane);
              const hidden = shownIndex === -1 || (zoomed !== null && zoomed !== pane.id);
              const rect = singleColumn || zoomed === pane.id ? full : (rects.get(pane.id) ?? full);
              const minimizable = shownPanes.length > 1 && shownIndex !== -1;
              return (
                <WorkspaceViewport
                  key={pane.id}
                  splitPane
                  data-workspace-pane={pane.id}
                  data-focused={(showFocus && focused) || undefined}
                  className={cn(
                    "group/pane absolute",
                    // Keeps this pane's fixed titlebar controls under the focused pane's sheets.
                    !focused && "isolate",
                    hidden && "invisible",
                    showFocus &&
                      focused &&
                      "after:pointer-events-none after:absolute after:inset-0 after:z-[45] after:ring-1 after:ring-primary/60 after:ring-inset after:content-['']",
                    draggingPaneId === pane.id && "opacity-50",
                  )}
                  style={
                    {
                      ...rectStyle(rect),
                      "--pane-actions-width": singleColumn
                        ? undefined
                        : paneActionsWidth(pane, false, minimizable),
                    } as CSSProperties
                  }
                  inert={hidden}
                  // Pointer only: a remounting pane refocuses its own composer, which is not a choice.
                  onPointerDownCapture={() => focusPane(pane.id)}
                  onPointerDown={(event) => onHeaderPointerDown(pane.id, event)}
                  onDoubleClick={(event) => {
                    if (!singleColumn && startsHeaderZoom(event.target)) toggleZoom();
                  }}
                >
                  {singleColumn ? null : (
                    <PaneActions
                      pane={pane}
                      zoomed={zoomed === pane.id}
                      minimizable={minimizable}
                    />
                  )}
                  {showNumbers && !hidden && shownIndex < 9 ? (
                    <span className="pointer-events-none absolute top-1.5 left-1.5 z-50 bg-primary px-1 text-2xs leading-4 font-medium text-primary-foreground tabular-nums">
                      {shownIndex + 1}
                    </span>
                  ) : null}
                  <RightPanelDockContext
                    value={{
                      paneId: pane.id,
                      focused,
                      slot: singleColumn ? null : dockSlot,
                      row: dockRow,
                    }}
                  >
                    <PaneContent
                      pane={pane}
                      focused={focused}
                      modalOpen={modalOpen}
                      routeShowsThread={routeShowsThread}
                    />
                  </RightPanelDockContext>
                  <PaneDropOverlay paneId={pane.id} />
                </WorkspaceViewport>
              );
            })}
          {handles.map((handle) => (
            <SplitHandleView key={handle.splitId} handle={handle} container={container} />
          ))}
        </div>
        <div ref={setDockSlot} className="flex min-h-0 shrink-0" data-right-panel-dock />
      </div>
      {minimized.length > 0 ? <MinimizedPaneStrip panes={minimized} /> : null}
    </div>
  );
}
