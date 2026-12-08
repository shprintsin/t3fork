import type { ReactNode } from "react";

import { WorkspaceStatusBar } from "./WorkspaceStatusBar";
import { WorkspaceTabStrip } from "./WorkspaceTabStrip";

/** The browser-like tab strip above whatever the active tab shows, and a status line under it. */
export function WorkspaceFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-svh min-h-0 min-w-0 flex-1 flex-col md:h-dvh">
      <WorkspaceTabStrip />
      {children}
      <WorkspaceStatusBar />
    </div>
  );
}
