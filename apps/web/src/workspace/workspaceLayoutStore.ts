import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import { useComposerDraftStore } from "../composerDraftStore";
import { randomUUID } from "../lib/utils";
import type { ThreadRouteTarget } from "../threadRoutes";
import { useClosedPanes } from "./closedPanes";
import { isLayout } from "./layoutGuards";
import {
  activateTab,
  activeTab,
  adjacentPane,
  compactScreen,
  adoptThread,
  applyRouteTarget,
  closedPane,
  closedScreen,
  closeTab,
  closePane as removePane,
  createLayout,
  dropWindow,
  dropThreadWindow,
  emptyPaneAt,
  focusPane,
  focusWindow,
  listPanes,
  minimizePane,
  moveTab,
  moveToScreen,
  openWindow,
  reopenClosed,
  resizeFocusedPane,
  resizeSplit,
  retargetDrafts,
  setPaneColor,
  splitPane,
  stepTab,
  swapPanes,
  togglePanePin,
  toggleZoom,
  uniqueWindows,
  unshareSplit,
  visibleRoot,
  withoutEmptied,
  updateActiveTab,
  type ClosedWindow,
  type PaneColor,
  type PaneDirection,
  type PaneDropZone,
  type SplitDirection,
  type WorkspaceLayout,
} from "./workspaceLayout";
import {
  isScreenWindow,
  sharesWorkspaceLayout,
  workspaceLayoutStorage,
  workspaceLayoutStorageKey,
} from "./workspaceWindows";

interface WorkspaceLayoutStoreState extends WorkspaceLayout {
  /** The route target last applied, so only a real navigation moves a thread into a pane. */
  routeKey: string | null;
  syncRoute: (routeKey: string | null, target: ThreadRouteTarget | null) => void;
  splitFocusedPane: (direction: SplitDirection) => void;
  /** Closes a window of the active screen for "Reopen closed" to bring back. */
  closePane: (paneId: string) => void;
  /** Takes a window away that went to another app window, so it is not "closed". */
  removePane: (paneId: string) => void;
  reopenClosed: (closed: ClosedWindow) => void;
  /** Shows another workspace's screens in place of these. */
  loadLayout: (layout: WorkspaceLayout) => void;
  focusPane: (paneId: string) => void;
  focusAdjacentPane: (direction: PaneDirection) => void;
  resizeSplit: (splitId: string, ratio: number) => void;
  /** Lets one side of a shared divider move alone; returns the split to drag. */
  unshareSplit: (splitId: string, paneId: string) => string;
  resizeFocusedPane: (direction: PaneDirection) => void;
  swapPanes: (paneId: string, otherId: string) => void;
  dropPane: (paneId: string, targetId: string, zone: PaneDropZone) => void;
  /** Moves a window to a screen, or to a new one after the last, and shows it there. */
  moveToScreen: (paneId: string, tabId: string | null) => void;
  dropThread: (target: ThreadRouteTarget, targetId: string, zone: PaneDropZone) => void;
  /** An empty, focused pane at a drop, for a new thread to open in. */
  emptyPaneAt: (targetId: string, zone: PaneDropZone) => void;
  toggleZoom: () => void;
  minimizePane: (paneId: string) => void;
  togglePanePin: (paneId: string) => void;
  setPaneColor: (paneId: string, color: PaneColor | null) => void;
  newWindow: () => void;
  closeTab: (tabId: string) => void;
  activateTab: (tabId: string) => void;
  stepScreen: (step: 1 | -1) => void;
  moveTab: (tabId: string, toIndex: number) => void;
  adoptThread: (target: ThreadRouteTarget) => void;
  /** Points windows out of focus at the threads their sent drafts became. */
  followSentDrafts: (threadByDraft: Readonly<Record<string, ScopedThreadRef>>) => void;
  /** Every screen at once, shrunk, to pick a window or move one to another slot. */
  overview: boolean;
  setOverview: (open: boolean) => void;
  /** Opens the window's screen and focuses it; closes the overview. */
  pickWindow: (paneId: string) => void;
}

export { isTarget } from "./layoutGuards";

const LAYOUT_STORAGE_KEY = workspaceLayoutStorageKey("t3fork:workspace-layout:v1");
let startupHydration = true;

/** The layout with a window still on this thread's draft pointed at the thread. */
function withSentDraft(layout: WorkspaceLayout, target: ThreadRouteTarget | null): WorkspaceLayout {
  const { tabs, activeTabId } = layout;
  if (target?.kind !== "server") return { tabs, activeTabId };
  const drafts = useComposerDraftStore.getState();
  return retargetDrafts({ tabs, activeTabId }, target, (draftId) => {
    const thread =
      drafts.getPromotedDraftRedirect(draftId) ?? drafts.getDraftSession(draftId)?.promotedTo;
    return thread != null && scopedThreadKey(thread) === scopedThreadKey(target.threadRef);
  });
}

export const useWorkspaceLayoutStore = create<WorkspaceLayoutStoreState>()(
  persist(
    (set, get) => ({
      ...createLayout(randomUUID),
      routeKey: null,
      syncRoute: (routeKey, target) =>
        set((state) => {
          if (state.routeKey === routeKey) return state;
          // A screen window can open on a thread its own stores lack; it never empties a shared pane.
          if (isScreenWindow && target === null) return { routeKey };
          return {
            routeKey,
            ...applyRouteTarget(withSentDraft(state, target), target, randomUUID),
          };
        }),
      splitFocusedPane: (direction) =>
        set((state) =>
          updateActiveTab(
            state,
            (tab) => splitPane(tab, tab.focusedPaneId, direction, randomUUID),
            randomUUID,
          ),
        ),
      closePane: (paneId) => {
        useClosedPanes.getState().remember(closedPane(get(), paneId));
        get().removePane(paneId);
      },
      removePane: (paneId) =>
        set((state) => updateActiveTab(state, (tab) => removePane(tab, paneId), randomUUID)),
      reopenClosed: (closed) =>
        set((state) => ({ ...reopenClosed(state, closed, randomUUID), overview: false })),
      loadLayout: (layout) => set({ ...uniqueWindows(layout), overview: false }),
      focusPane: (paneId) =>
        set((state) => updateActiveTab(state, (tab) => focusPane(tab, paneId), randomUUID)),
      focusAdjacentPane: (direction) =>
        set((state) => {
          const tab = activeTab(state);
          const paneId = adjacentPane(tab, tab.focusedPaneId, direction);
          if (paneId !== null)
            return updateActiveTab(state, (current) => focusPane(current, paneId), randomUUID);
          // Past a screen's side edge, focus goes on to the next screen.
          if (direction === "left" || direction === "right") {
            return stepTab(state, direction === "right" ? 1 : -1);
          }
          return state;
        }),
      resizeSplit: (splitId, ratio) =>
        set((state) =>
          updateActiveTab(state, (tab) => resizeSplit(tab, splitId, ratio), randomUUID),
        ),
      unshareSplit: (splitId, paneId) => {
        let dragged = splitId;
        set((state) =>
          updateActiveTab(
            state,
            (tab) => {
              const result = unshareSplit(tab, splitId, paneId, randomUUID);
              dragged = result.splitId;
              return result.tab;
            },
            randomUUID,
          ),
        );
        return dragged;
      },
      resizeFocusedPane: (direction) =>
        set((state) =>
          updateActiveTab(
            state,
            (tab) => resizeFocusedPane(tab, direction, randomUUID),
            randomUUID,
          ),
        ),
      swapPanes: (paneId, otherId) =>
        set((state) =>
          updateActiveTab(state, (tab) => swapPanes(tab, paneId, otherId), randomUUID),
        ),
      dropPane: (paneId, targetId, zone) =>
        set((state) => {
          const from = state.tabs.find((tab) =>
            listPanes(tab.root).some((pane) => pane.id === paneId),
          );
          const moved = dropWindow(state, paneId, targetId, zone, randomUUID);
          // The overview shows every screen, so one emptied there stays as a place to drop.
          return state.overview || !from ? moved : withoutEmptied(moved, from.id);
        }),
      moveToScreen: (paneId, tabId) =>
        set((state) => moveToScreen(state, paneId, tabId, randomUUID)),
      dropThread: (target, targetId, zone) =>
        set((state) =>
          dropThreadWindow(withSentDraft(state, target), target, targetId, zone, randomUUID),
        ),
      emptyPaneAt: (targetId, zone) =>
        set((state) =>
          updateActiveTab(state, (tab) => emptyPaneAt(tab, targetId, zone, randomUUID), randomUUID),
        ),
      toggleZoom: () => set((state) => updateActiveTab(state, toggleZoom, randomUUID)),
      minimizePane: (paneId) =>
        set((state) => updateActiveTab(state, (tab) => minimizePane(tab, paneId), randomUUID)),
      togglePanePin: (paneId) =>
        set((state) => updateActiveTab(state, (tab) => togglePanePin(tab, paneId), randomUUID)),
      setPaneColor: (paneId, color) =>
        set((state) =>
          updateActiveTab(state, (tab) => setPaneColor(tab, paneId, color), randomUUID),
        ),
      newWindow: () => set((state) => openWindow(state, null, randomUUID)),
      closeTab: (tabId) => {
        useClosedPanes.getState().remember(closedScreen(get(), tabId));
        set((state) => closeTab(state, tabId, randomUUID));
      },
      activateTab: (tabId) => set((state) => activateTab(state, tabId)),
      stepScreen: (step) => set((state) => stepTab(state, step)),
      moveTab: (tabId, toIndex) => set((state) => moveTab(state, tabId, toIndex)),
      adoptThread: (target) =>
        set((state) => adoptThread(withSentDraft(state, target), target, randomUUID)),
      followSentDrafts: (threadByDraft) =>
        set((state) => {
          const focused = activeTab(state).focusedPaneId;
          let layout: WorkspaceLayout = state;
          for (const pane of state.tabs.flatMap((tab) => listPanes(tab.root))) {
            if (pane.target?.kind !== "draft" || pane.id === focused) continue;
            const threadRef = threadByDraft[pane.target.draftId];
            if (!threadRef) continue;
            layout = retargetDrafts(
              layout,
              { kind: "server", threadRef },
              (_draftId, paneId) => paneId === pane.id,
            );
          }
          return layout === state ? state : uniqueWindows(layout);
        }),
      overview: false,
      setOverview: (overview) => set({ overview }),
      pickWindow: (paneId) => set((state) => ({ ...focusWindow(state, paneId), overview: false })),
    }),
    {
      name: LAYOUT_STORAGE_KEY,
      storage: createJSONStorage(() => resolveStorage(workspaceLayoutStorage())),
      version: 1,
      partialize: ({ tabs, activeTabId }) => ({ tabs, activeTabId }),
      // Screens saved with fixed slots kept empty windows; at startup they drop out so the others take
      // the space. A later reload, from another window's change, keeps that window's empty panes.
      merge: (persisted, current) => {
        if (!isLayout(persisted)) return current;
        // Another window may have closed the screen this one showed.
        const activeTabId =
          [persisted.activeTabId, current.activeTabId].find((id) =>
            persisted.tabs.some((tab) => tab.id === id),
          ) ?? persisted.tabs[0]!.id;
        return startupHydration && !isScreenWindow
          ? {
              ...current,
              ...uniqueWindows({ tabs: persisted.tabs.map(compactScreen), activeTabId }),
            }
          : { ...current, tabs: persisted.tabs, activeTabId };
      },
    },
  ),
);

startupHydration = false;

// Screens are shared between monitors. The viewing mode belongs to this window alone.
export const useSingleWindow = create<{ enabled: boolean; toggle: () => void }>()(
  persist(
    (set) => ({
      enabled: false,
      toggle: () => {
        if (useWorkspaceLayoutStore.getState().overview)
          useWorkspaceLayoutStore.getState().setOverview(false);
        set((state) => ({ enabled: !state.enabled }));
      },
    }),
    {
      name: workspaceLayoutStorageKey(isScreenWindow ? "panes:screen:single" : "panes:single"),
      storage: createJSONStorage(() => window.sessionStorage),
      partialize: ({ enabled }) => ({ enabled }),
    },
  ),
);

if (typeof window !== "undefined" && sharesWorkspaceLayout) {
  window.addEventListener("storage", (event) => {
    if (event.key !== LAYOUT_STORAGE_KEY || event.storageArea !== window.localStorage) return;
    void useWorkspaceLayoutStore.persist.rehydrate();
  });
}

/** Whether the active tab shows more than one pane, so the number keys pick panes. */
export function isSplitViewActive(): boolean {
  return (
    !useSingleWindow.getState().enabled &&
    visibleRoot(activeTab(useWorkspaceLayoutStore.getState())).kind === "split"
  );
}
