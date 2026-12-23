import type { DragEvent } from "react";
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
  store.removePane(paneId);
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

function leaveScreen(id: string) {
  const store = useWorkspaceLayoutStore.getState();
  if (store.activeTabId !== id) return;
  const index = store.tabs.findIndex((tab) => tab.id === id);
  const neighbour = store.tabs[index + 1] ?? store.tabs[index - 1];
  if (neighbour) store.activateTab(neighbour.id);
}

export async function moveScreenToOtherMonitor(
  id?: string,
  at?: { x: number; y: number },
): Promise<void> {
  const store = useWorkspaceLayoutStore.getState();
  const tab = id ? store.tabs.find((item) => item.id === id) : activeTab(store);
  if (!tab || isPaneWindow) return;
  if (!(await openScreenWindow(tab.id, focusedPane(tab).target, at).catch(() => false))) {
    const m = await getMessages();
    toastManager.add({ type: "error", title: m(msg("Could not open a new window.")) });
    return;
  }
  leaveScreen(tab.id);
}

const SCREEN_DRAG_TYPE = "application/x-panes-screen";
let draggingScreen: string | null = null;

export function screenDragHandlers(id: string) {
  if (isPaneWindow) return {};
  return {
    draggable: true,
    onDragStart(event: DragEvent) {
      draggingScreen = id;
      event.dataTransfer.setData(SCREEN_DRAG_TYPE, id);
      event.dataTransfer.effectAllowed = "move";
    },
    onDragEnd(event: DragEvent) {
      draggingScreen = null;
      if (event.dataTransfer.dropEffect === "move") {
        leaveScreen(id);
      } else if (
        event.dataTransfer.dropEffect === "none" &&
        (event.clientX < 0 ||
          event.clientY < 0 ||
          event.clientX >= window.innerWidth ||
          event.clientY >= window.innerHeight)
      ) {
        void moveScreenToOtherMonitor(id, { x: event.screenX, y: event.screenY });
      }
    },
  };
}

export function listenForScreenDrops() {
  if (isPaneWindow) return;
  const receive = (event: globalThis.DragEvent) => {
    const transfer = event.dataTransfer;
    if (draggingScreen || !transfer?.types.includes(SCREEN_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    transfer.dropEffect = "move";
    if (event.type !== "drop") return;
    const id = transfer.getData(SCREEN_DRAG_TYPE);
    const store = useWorkspaceLayoutStore.getState();
    if (!store.tabs.some((tab) => tab.id === id)) return;
    store.activateTab(id);
    store.setOverview(false);
    window.focus();
  };
  window.addEventListener("dragover", receive, true);
  window.addEventListener("drop", receive, true);
  return () => {
    window.removeEventListener("dragover", receive, true);
    window.removeEventListener("drop", receive, true);
  };
}
