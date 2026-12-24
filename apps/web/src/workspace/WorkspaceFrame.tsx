import type { ReactNode } from "react";

import { ControlBoard } from "../board/ControlBoard";
import { useBoardStore } from "../board/boardStore";
import { cn } from "../lib/utils";
import { FocusModeBar } from "./FocusModeBar";
import { useFocusMode } from "./focusMode";
import { useSingleWindow } from "./workspaceLayoutStore";
import { WindowDragEdges } from "./WindowDragEdges";
import { WorkspaceStatusBar } from "./WorkspaceStatusBar";
import { WorkspaceTabStrip } from "./WorkspaceTabStrip";

/** The browser-like tab strip above whatever the active tab shows, and a status line under it. */
export function WorkspaceFrame({ children }: { children: ReactNode }) {
  const single = useSingleWindow((state) => state.enabled);
  const focus = useFocusMode((state) => state.enabled);
  // The board steps aside while one of its cards is dragged onto a window.
  const covered = useBoardStore((state) => state.open && !state.dragging);
  return (
    <div className="flex h-svh min-h-0 min-w-0 flex-1 flex-col md:h-dvh">
      {focus ? <FocusModeBar /> : <WorkspaceTabStrip />}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          inert={covered}
          className={cn("flex min-h-0 min-w-0 flex-1 flex-col", covered && "isolate")}
        >
          {children}
        </div>
        {covered ? null : <WindowDragEdges />}
        <ControlBoard />
      </div>
      {single || focus ? null : <WorkspaceStatusBar />}
    </div>
  );
}
