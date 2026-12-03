import { Outlet } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { ThreadRouteView } from "../components/ThreadRouteView";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { SidebarInset } from "../components/ui/sidebar";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/utils";
import { WorkspaceViewport } from "./WorkspaceViewport";
import {
  activeTab,
  listPanes,
  paneRects,
  splitHandles,
  type PaneRect,
  type SplitHandle,
  type WorkspacePane,
} from "./workspaceLayout";
import { useWorkspaceLayoutStore } from "./workspaceLayoutStore";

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
  const [dragging, setDragging] = useState(false);
  const row = handle.direction === "row";
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = container.current?.getBoundingClientRect();
    if (!box || event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    setDragging(true);
    const onMove = (move: PointerEvent) => {
      const ratio = row
        ? (move.clientX - box.left - handle.x * box.width) / (handle.width * box.width)
        : (move.clientY - box.top - handle.y * box.height) / (handle.height * box.height);
      resizeSplit(handle.splitId, ratio);
    };
    const onUp = () => {
      setDragging(false);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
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

/** Drag a pane by its grip and drop it on another pane to trade places. */
function PaneGrip({
  paneId,
  onDrag,
}: {
  paneId: string;
  onDrag: (over: string | null, done: boolean) => void;
}) {
  const gt = useGT();
  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const paneAt = (move: PointerEvent) => {
      const pane = document
        .elementsFromPoint(move.clientX, move.clientY)
        .find((element) => element instanceof HTMLElement && element.dataset.workspacePane)
        ?.getAttribute("data-workspace-pane");
      return pane && pane !== paneId ? pane : null;
    };
    onDrag(null, false);
    const onMove = (move: PointerEvent) => onDrag(paneAt(move), false);
    const onUp = (up: PointerEvent) => {
      onDrag(up.type === "pointerup" ? paneAt(up) : null, true);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };
  return (
    <SharedTooltipTrigger
      label={gt`Drag to move pane`}
      render={
        <button
          type="button"
          aria-label={gt`Drag to move pane`}
          className="absolute top-0 left-1/2 z-[46] flex h-2.5 w-16 -translate-x-1/2 cursor-grab touch-none items-start justify-center pt-1 opacity-0 transition-opacity group-hover/pane:opacity-100 focus-visible:opacity-100 active:cursor-grabbing [-webkit-app-region:no-drag]"
          onPointerDown={onPointerDown}
        >
          <span className="h-1 w-10 rounded-full bg-muted-foreground/50 hover:bg-primary/80" />
        </button>
      }
    />
  );
}

function EmptyPane() {
  return (
    <SidebarInset className="h-full">
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>
            <T>Empty pane</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>Pick a thread in the sidebar to show it here.</T>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </SidebarInset>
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
  if (!focused || routeShowsThread) return <EmptyPane />;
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
  const swapPanes = useWorkspaceLayoutStore((state) => state.swapPanes);
  const [drag, setDrag] = useState<{ paneId: string; over: string | null } | null>(null);
  const singleColumn = useMediaQuery("max-sm");
  const panes = listPanes(tab.root);
  const rects = new Map(paneRects(tab.root).map((rect) => [rect.paneId, rect]));
  const handles = singleColumn ? [] : splitHandles(tab.root);
  const showFocus = panes.length > 1 && !singleColumn;
  return (
    <div
      ref={container}
      className={cn("relative min-h-0 min-w-0 flex-1", drag && "cursor-grabbing select-none")}
    >
      {/* A stable order, so moving a pane restyles it instead of moving its node and losing scroll. */}
      {panes
        .toSorted((a, b) => a.id.localeCompare(b.id))
        .map((pane) => {
          const focused = pane.id === tab.focusedPaneId;
          if (singleColumn && !focused) return null;
          const rect = singleColumn ? { x: 0, y: 0, width: 1, height: 1 } : rects.get(pane.id)!;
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
                showFocus &&
                  focused &&
                  "after:pointer-events-none after:absolute after:inset-0 after:z-[45] after:ring-1 after:ring-primary/60 after:ring-inset after:content-['']",
                drag?.paneId === pane.id && "opacity-60",
                drag?.over === pane.id &&
                  "before:pointer-events-none before:absolute before:inset-1 before:z-[47] before:rounded-lg before:bg-primary/10 before:ring-2 before:ring-primary before:content-['']",
              )}
              style={rectStyle(rect)}
              // Pointer only: a remounting pane refocuses its own composer, which is not a choice.
              onPointerDownCapture={() => focusPane(pane.id)}
            >
              {showFocus ? (
                <PaneGrip
                  paneId={pane.id}
                  onDrag={(over, done) => {
                    if (!done) return setDrag({ paneId: pane.id, over });
                    setDrag(null);
                    if (over !== null) swapPanes(pane.id, over);
                  }}
                />
              ) : null}
              <PaneContent
                pane={pane}
                focused={focused}
                modalOpen={modalOpen}
                routeShowsThread={routeShowsThread}
              />
            </WorkspaceViewport>
          );
        })}
      {handles.map((handle) => (
        <SplitHandleView key={handle.splitId} handle={handle} container={container} />
      ))}
    </div>
  );
}
