import { getMessages, msg } from "gt-react";

import { toastManager } from "../components/ui/toast";
import { activeTab, focusedPane, listPanes, type WorkspacePane } from "./workspaceLayout";
import { useWorkspaceLayoutStore } from "./workspaceLayoutStore";
import {
  canMovePaneToWindow,
  isPaneWindow,
  openScreenWindow,
  openThreadInNewWindow,
  sendThreadToMainWindow,
} from "./workspaceWindows";

function paneInActiveTab(paneId: string | undefined): WorkspacePane | null {
  const tab = activeTab(useWorkspaceLayoutStore.getState());
  const id = paneId ?? tab.focusedPaneId;
  return listPanes(tab.root).find((pane) => pane.id === id) ?? null;
}

/** A pane that leaves takes its window with it when it was the window's last pane. */
function removeMovedPane(paneId: string) {
  const store = useWorkspaceLayoutStore.getState();
  const lastPane = store.tabs.length === 1 && listPanes(activeTab(store).root).length === 1;
  if (isPaneWindow && lastPane) {
    window.close();
    return;
  }
  store.closePane(paneId);
}

export function canPopOutPane(pane: WorkspacePane): boolean {
  return canMovePaneToWindow(pane.target);
}

/** Moves a pane's thread into a new window; the focused pane when no pane is named. */
export async function popOutPane(paneId?: string, at?: { x: number; y: number }): Promise<void> {
  const pane = paneInActiveTab(paneId);
  if (pane === null || !canMovePaneToWindow(pane.target)) return;
  const opened = await openThreadInNewWindow(pane.target, at).catch(() => false);
  if (!opened) {
    const m = await getMessages();
    toastManager.add({ type: "error", title: m(msg("Could not open a new window.")) });
    return;
  }
  removeMovedPane(pane.id);
}

/** Hands a pane window's thread back to the main window, which shows it beside its focused pane. */
export async function movePaneToMainWindow(paneId?: string): Promise<void> {
  const pane = paneInActiveTab(paneId);
  if (!isPaneWindow || pane === null || pane.target === null) return;
  if (!(await sendThreadToMainWindow(pane.target))) {
    const m = await getMessages();
    toastManager.add({
      type: "warning",
      title: m(msg("The main window is not open.")),
      description: m(msg("Open the main window, then try again.")),
    });
    return;
  }
  removeMovedPane(pane.id);
}

/** Shows the current screen in a window on another monitor; this window moves on to a neighbour. */
export async function moveScreenToOtherMonitor(): Promise<void> {
  const store = useWorkspaceLayoutStore.getState();
  const tab = activeTab(store);
  if (!(await openScreenWindow(tab.id, focusedPane(tab).target).catch(() => false))) {
    const m = await getMessages();
    toastManager.add({ type: "error", title: m(msg("Could not open a new window.")) });
    return;
  }
  const index = store.tabs.findIndex((candidate) => candidate.id === tab.id);
  const neighbour = store.tabs[index + 1] ?? store.tabs[index - 1];
  if (neighbour) useWorkspaceLayoutStore.getState().activateTab(neighbour.id);
}
