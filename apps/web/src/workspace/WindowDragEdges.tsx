import { useGT } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";

import { cn } from "../lib/utils";
import { setPaneDropHint } from "./paneDrop";
import { draggedWindow, isWindowDrag, useWindowDrag, watchWindowDrags } from "./windowDrag";
import { listPanes } from "./workspaceLayout";
import { useSingleWindow, useWorkspaceLayoutStore } from "./workspaceLayoutStore";

/** How long a dragged window waits at an edge before the next screen comes into view. */
const TURN_MS = 700;

/**
 * An edge a dragged window can leave by. Let go right away, the window moves to the screen named
 * there. Held, that screen comes into view, to drop the window at a place on it.
 */
function DragEdge({ side }: { side: "left" | "right" }) {
  const gt = useGT();
  const tabs = useWorkspaceLayoutStore((state) => state.tabs);
  const activeIndex = useWorkspaceLayoutStore((state) =>
    state.tabs.findIndex((tab) => tab.id === state.activeTabId),
  );
  const moveToScreen = useWorkspaceLayoutStore((state) => state.moveToScreen);
  const stepScreen = useWorkspaceLayoutStore((state) => state.stepScreen);
  const draggedId = useWindowDrag((state) => state.paneId);
  const since = useRef(0);
  const [hover, setHover] = useState<"no" | "over" | "turned">("no");
  const next = activeIndex + (side === "left" ? -1 : 1);
  // Once a screen has come into view, letting go leaves the window on it.
  const index = hover === "turned" ? activeIndex : next;
  const screen = tabs[index];
  const panes = listPanes(tabs[activeIndex]!.root);
  const alone = panes.length === 1 && panes[0]!.id === draggedId;
  // A new screen is no change for a window that has the last one to itself.
  if (!screen && (side === "left" || (alone && hover !== "turned"))) return null;
  const onDragOver = (event: DragEvent) => {
    if (!isWindowDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const now = performance.now();
    if (hover === "no") {
      since.current = now;
      setHover("over");
      setPaneDropHint(null);
    } else if (now - since.current >= TURN_MS && tabs[next]) {
      since.current = now;
      stepScreen(side === "left" ? -1 : 1);
      setHover("turned");
    }
  };
  const Icon = !screen ? PlusIcon : side === "left" ? ChevronLeftIcon : ChevronRightIcon;
  return (
    <div
      data-window-drag-edge={side}
      className={cn(
        "absolute inset-y-0 z-[70] flex w-11 border-primary bg-background/85 text-muted-foreground",
        side === "left" ? "left-0 border-r-2" : "right-0 border-l-2",
        hover !== "no" && "bg-primary text-primary-foreground",
      )}
      onDragOver={onDragOver}
      onDragLeave={() => setHover("no")}
      onDrop={(event) => {
        const source = draggedWindow(event);
        if (!source) return;
        event.preventDefault();
        moveToScreen(source, screen?.id ?? null);
      }}
    >
      <span className="pointer-events-none m-auto flex items-center gap-2 text-xs font-medium [writing-mode:vertical-rl]">
        <Icon className="size-4" />
        {screen ? gt`Screen ${{ number: index + 1 }}` : gt`New screen`}
      </span>
    </div>
  );
}

/** Shows the screens to either side while a window is dragged. */
export function WindowDragEdges() {
  const dragging = useWindowDrag((state) => state.over);
  const overview = useWorkspaceLayoutStore((state) => state.overview);
  const single = useSingleWindow((state) => state.enabled);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows native drags over the browser window
  useEffect(watchWindowDrags, []);
  if (!dragging || overview || single) return null;
  return (
    <>
      <DragEdge side="left" />
      <DragEdge side="right" />
    </>
  );
}
