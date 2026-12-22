import type { ReactNode } from "react";

import { useSingleWindow } from "./workspaceLayoutStore";
import { WorkspaceStatusBar } from "./WorkspaceStatusBar";
import { WorkspaceTabStrip } from "./WorkspaceTabStrip";

/** The browser-like tab strip above whatever the active tab shows, and a status line under it. */
export function WorkspaceFrame({ children }: { children: ReactNode }) {
  const single = useSingleWindow((state) => state.enabled);
  return (
    <div className="flex h-svh min-h-0 min-w-0 flex-1 flex-col md:h-dvh">
      <WorkspaceTabStrip />
      {children}
      {single ? null : <WorkspaceStatusBar />}
    </div>
  );
}
