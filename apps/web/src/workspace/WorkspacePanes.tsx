import { Outlet } from "@tanstack/react-router";
import { T } from "gt-react";
import { useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

import { ThreadRouteView } from "../components/ThreadRouteView";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../components/ui/empty";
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
  const row = handle.direction === "row";
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = container.current?.getBoundingClientRect();
    if (!box || event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const onMove = (move: PointerEvent) => {
      const ratio = row
        ? (move.clientX - box.left - handle.x * box.width) / (handle.width * box.width)
        : (move.clientY - box.top - handle.y * box.height) / (handle.height * box.height);
      resizeSplit(handle.splitId, ratio);
    };
    const onUp = () => {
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
      className={cn(
        "absolute z-40 touch-none bg-border before:absolute before:content-[''] hover:bg-primary/50",
        row
          ? "w-px -translate-x-1/2 cursor-col-resize before:inset-y-0 before:-inset-x-1"
          : "h-px -translate-y-1/2 cursor-row-resize before:inset-x-0 before:-inset-y-1",
      )}
      style={style}
      onPointerDown={onPointerDown}
      onDoubleClick={() => resizeSplit(handle.splitId, 0.5)}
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
  const singleColumn = useMediaQuery("max-sm");
  const panes = listPanes(tab.root);
  const rects = new Map(paneRects(tab.root).map((rect) => [rect.paneId, rect]));
  const handles = singleColumn ? [] : splitHandles(tab.root);
  const showFocus = panes.length > 1 && !singleColumn;
  return (
    <div ref={container} className="relative min-h-0 min-w-0 flex-1">
      {panes.map((pane) => {
        const focused = pane.id === tab.focusedPaneId;
        if (singleColumn && !focused) return null;
        const rect = singleColumn ? { x: 0, y: 0, width: 1, height: 1 } : rects.get(pane.id)!;
        return (
          <WorkspaceViewport
            key={pane.id}
            splitPane
            data-workspace-pane={pane.id}
            className={cn(
              "absolute",
              // Keeps this pane's fixed titlebar controls under the focused pane's sheets.
              !focused && "isolate",
              showFocus &&
                focused &&
                "after:pointer-events-none after:absolute after:inset-0 after:z-[45] after:ring-1 after:ring-primary/40 after:ring-inset after:content-['']",
            )}
            style={rectStyle(rect)}
            // Pointer only: a remounting pane refocuses its own composer, which is not a choice.
            onPointerDownCapture={() => focusPane(pane.id)}
          >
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
