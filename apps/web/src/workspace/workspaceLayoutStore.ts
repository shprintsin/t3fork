import { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import { randomUUID } from "../lib/utils";
import type { ThreadRouteTarget } from "../threadRoutes";
import {
  activateTab,
  activeTab,
  adjacentPane,
  compactScreen,
  adoptThread,
  applyRouteTarget,
  closeTab,
  closePane as removePane,
  createLayout,
  dropWindow,
  dropThread,
  emptyPaneAt,
  focusPane,
  focusWindow,
  isPaneColor,
  minimizePane,
  moveTab,
  openWindow,
  resizeFocusedPane,
  resizeSplit,
  setPaneColor,
  splitPane,
  stepTab,
  swapPanes,
  togglePanePin,
  toggleZoom,
  unshareSplit,
  visibleRoot,
  updateActiveTab,
  type PaneColor,
  type PaneDirection,
  type PaneDropZone,
  type SplitDirection,
  type WorkspaceLayout,
  type WorkspaceNode,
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
  closePane: (paneId: string) => void;
  focusPane: (paneId: string) => void;
  focusAdjacentPane: (direction: PaneDirection) => void;
  resizeSplit: (splitId: string, ratio: number) => void;
  /** Lets one side of a shared divider move alone; returns the split to drag. */
  unshareSplit: (splitId: string, paneId: string) => string;
  resizeFocusedPane: (direction: PaneDirection) => void;
  swapPanes: (paneId: string, otherId: string) => void;
  dropPane: (paneId: string, targetId: string, zone: PaneDropZone) => void;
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
  /** Every screen at once, shrunk, to pick a window or move one to another slot. */
  overview: boolean;
  setOverview: (open: boolean) => void;
  /** Opens the window's screen and focuses it; closes the overview. */
  pickWindow: (paneId: string) => void;
}

const isThreadRef = Schema.is(ScopedThreadRef);

export function isTarget(value: unknown): value is ThreadRouteTarget | null {
  if (value === null) return true;
  const target = value as ThreadRouteTarget | undefined;
  if (target?.kind === "server") return isThreadRef(target.threadRef);
  return target?.kind === "draft" && typeof target.draftId === "string";
}

function isNode(value: unknown): value is WorkspaceNode {
  const node = value as WorkspaceNode | undefined;
  if (!node || typeof node.id !== "string") return false;
  if (node.kind === "pane") {
    return isTarget(node.target) && (node.color === undefined || isPaneColor(node.color));
  }
  return (
    node.kind === "split" &&
    (node.direction === "row" || node.direction === "column") &&
    typeof node.ratio === "number" &&
    isNode(node.first) &&
    isNode(node.second)
  );
}

function isPaneIdList(value: unknown): boolean {
  return (
    value === undefined ||
    (Array.isArray(value) && value.every((paneId: unknown) => typeof paneId === "string"))
  );
}

function isLayout(value: unknown): value is WorkspaceLayout {
  const layout = value as WorkspaceLayout | undefined;
  return (
    Array.isArray(layout?.tabs) &&
    layout.tabs.length > 0 &&
    layout.tabs.every(
      (tab) =>
        typeof tab?.id === "string" &&
        typeof tab.focusedPaneId === "string" &&
        (tab.zoomedPaneId === undefined || typeof tab.zoomedPaneId === "string") &&
        isPaneIdList(tab.minimizedPaneIds) &&
        isPaneIdList(tab.pinnedPaneIds) &&
        isNode(tab.root),
    ) &&
    typeof layout.activeTabId === "string"
  );
}

const LAYOUT_STORAGE_KEY = workspaceLayoutStorageKey("t3fork:workspace-layout:v1");
let startupHydration = true;

export const useWorkspaceLayoutStore = create<WorkspaceLayoutStoreState>()(
  persist(
    (set) => ({
      ...createLayout(randomUUID),
      routeKey: null,
      syncRoute: (routeKey, target) =>
        set((state) => {
          if (state.routeKey === routeKey) return state;
          // A screen window can open on a thread its own stores lack; it never empties a shared pane.
          if (isScreenWindow && target === null) return { routeKey };
          return { routeKey, ...applyRouteTarget(state, target, randomUUID) };
        }),
      splitFocusedPane: (direction) =>
        set((state) =>
          updateActiveTab(
            state,
            (tab) => splitPane(tab, tab.focusedPaneId, direction, randomUUID),
            randomUUID,
          ),
        ),
      closePane: (paneId) =>
        set((state) => updateActiveTab(state, (tab) => removePane(tab, paneId), randomUUID)),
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
        set((state) => dropWindow(state, paneId, targetId, zone, randomUUID)),
      dropThread: (target, targetId, zone) =>
        set((state) =>
          updateActiveTab(
            state,
            (tab) => dropThread(tab, target, targetId, zone, randomUUID),
            randomUUID,
          ),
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
      closeTab: (tabId) => set((state) => closeTab(state, tabId, randomUUID)),
      activateTab: (tabId) => set((state) => activateTab(state, tabId)),
      stepScreen: (step) => set((state) => stepTab(state, step)),
      moveTab: (tabId, toIndex) => set((state) => moveTab(state, tabId, toIndex)),
      adoptThread: (target) => set((state) => adoptThread(state, target, randomUUID)),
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
      merge: (persisted, current) =>
        isLayout(persisted)
          ? {
              ...current,
              tabs:
                startupHydration && !isScreenWindow
                  ? persisted.tabs.map((tab) => compactScreen(tab))
                  : persisted.tabs,
              // Another window may have closed the screen this one showed.
              activeTabId:
                [persisted.activeTabId, current.activeTabId].find((id) =>
                  persisted.tabs.some((tab) => tab.id === id),
                ) ?? persisted.tabs[0]!.id,
            }
          : current,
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
