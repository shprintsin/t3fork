import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { useGT } from "gt-react";

import { RemoteHealthDot } from "../remoteHealth/RemoteHealthStrip";
import { useQuietThreadShell, useQuietThreadShells } from "../state/entities";
import { activeTab, focusedPane, listPanes } from "./workspaceLayout";
import { useWorkspaceLayoutStore } from "./workspaceLayoutStore";

/** A terminal-style status line under the panes: what runs, where you are, the keys to reach for. */
export function WorkspaceStatusBar() {
  const gt = useGT();
  const running = useQuietThreadShells(true).filter(
    (shell) => shell.archivedAt === null && resolveThreadListStatus(shell) === "working",
  ).length;
  const tabs = useWorkspaceLayoutStore((state) => state.tabs);
  const tab = useWorkspaceLayoutStore(activeTab);
  const target = focusedPane(tab).target;
  const shell = useQuietThreadShell(target?.kind === "server" ? target.threadRef : null);
  const windowCount = tabs.reduce(
    (count, screen) => count + listPanes(screen.root).filter((pane) => pane.target).length,
    0,
  );
  return (
    <footer
      data-workspace-status-bar
      className="flex h-6 shrink-0 items-center gap-4 overflow-hidden border-t bg-sidebar px-3 font-mono text-2xs whitespace-nowrap text-muted-foreground"
    >
      <span className="bg-primary px-1.5 font-bold text-primary-foreground">PANES</span>
      <span>
        <span className={running > 0 ? "text-warning-foreground" : undefined}>●</span>{" "}
        {gt`${running} running`}
      </span>
      {shell?.branch ? <span>⎇ {shell.branch}</span> : null}
      <span>
        {gt`${windowCount} windows`} · {gt`screen ${tabs.indexOf(tab) + 1}/${tabs.length}`}
      </span>
      <RemoteHealthDot />
      <span className="flex-1" />
      <span>{gt`Ctrl+Alt+O all windows`}</span>
      <span>{gt`Ctrl+Ins prompt`}</span>
      <span>{gt`Ctrl+Alt+M notes`}</span>
    </footer>
  );
}
