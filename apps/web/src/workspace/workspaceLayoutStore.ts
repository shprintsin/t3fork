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
  addTab,
  adjacentPane,
  adoptThread,
  applyRouteTarget,
  closePane,
  closeTab,
  createLayout,
  createTab,
  cycleTab,
  dropPane,
  dropThread,
  focusPane,
  minimizePane,
  moveTab,
  resizeFocusedPane,
  resizeSplit,
  splitPane,
  swapPanes,
  togglePanePin,
  toggleZoom,
  unshareSplit,
  visibleRoot,
  updateActiveTab,
  type PaneDirection,
  type PaneDropZone,
  type SplitDirection,
  type WorkspaceLayout,
  type WorkspaceNode,
} from "./workspaceLayout";
import { workspaceLayoutStorage, workspaceLayoutStorageKey } from "./workspaceWindows";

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
  toggleZoom: () => void;
  minimizePane: (paneId: string) => void;
  togglePanePin: (paneId: string) => void;
  newTab: () => void;
  closeTab: (tabId: string) => void;
  activateTab: (tabId: string) => void;
  cycleTab: (step: 1 | -1) => void;
  moveTab: (tabId: string, toIndex: number) => void;
  adoptThread: (target: ThreadRouteTarget) => void;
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
  if (node.kind === "pane") return isTarget(node.target);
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
    layout.tabs.some((tab) => tab.id === layout.activeTabId)
  );
}

export const useWorkspaceLayoutStore = create<WorkspaceLayoutStoreState>()(
  persist(
    (set) => ({
      ...createLayout(randomUUID),
      routeKey: null,
      syncRoute: (routeKey, target) =>
        set((state) =>
          state.routeKey === routeKey
            ? state
            : { routeKey, ...applyRouteTarget(state, target, randomUUID) },
        ),
      splitFocusedPane: (direction) =>
        set((state) =>
          updateActiveTab(
            state,
            (tab) => splitPane(tab, tab.focusedPaneId, direction, randomUUID),
            randomUUID,
          ),
        ),
      closePane: (paneId) =>
        set((state) => updateActiveTab(state, (tab) => closePane(tab, paneId), randomUUID)),
      focusPane: (paneId) =>
        set((state) => updateActiveTab(state, (tab) => focusPane(tab, paneId), randomUUID)),
      focusAdjacentPane: (direction) =>
        set((state) =>
          updateActiveTab(
            state,
            (tab) => {
              const paneId = adjacentPane(tab, tab.focusedPaneId, direction);
              return paneId === null ? tab : focusPane(tab, paneId);
            },
            randomUUID,
          ),
        ),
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
        set((state) =>
          updateActiveTab(
            state,
            (tab) => dropPane(tab, paneId, targetId, zone, randomUUID),
            randomUUID,
          ),
        ),
      dropThread: (target, targetId, zone) =>
        set((state) =>
          updateActiveTab(
            state,
            (tab) => dropThread(tab, target, targetId, zone, randomUUID),
            randomUUID,
          ),
        ),
      toggleZoom: () => set((state) => updateActiveTab(state, toggleZoom, randomUUID)),
      minimizePane: (paneId) =>
        set((state) => updateActiveTab(state, (tab) => minimizePane(tab, paneId), randomUUID)),
      togglePanePin: (paneId) =>
        set((state) => updateActiveTab(state, (tab) => togglePanePin(tab, paneId), randomUUID)),
      newTab: () => set((state) => addTab(state, createTab(randomUUID))),
      closeTab: (tabId) => set((state) => closeTab(state, tabId, randomUUID)),
      activateTab: (tabId) => set((state) => activateTab(state, tabId)),
      cycleTab: (step) => set((state) => cycleTab(state, step)),
      moveTab: (tabId, toIndex) => set((state) => moveTab(state, tabId, toIndex)),
      adoptThread: (target) => set((state) => adoptThread(state, target, randomUUID)),
    }),
    {
      name: workspaceLayoutStorageKey("t3fork:workspace-layout:v1"),
      storage: createJSONStorage(() => resolveStorage(workspaceLayoutStorage())),
      version: 1,
      partialize: ({ tabs, activeTabId }) => ({ tabs, activeTabId }),
      merge: (persisted, current) =>
        isLayout(persisted)
          ? { ...current, tabs: persisted.tabs, activeTabId: persisted.activeTabId }
          : current,
    },
  ),
);

/** Whether the active tab shows more than one pane, so the number keys pick panes. */
export function isSplitViewActive(): boolean {
  return visibleRoot(activeTab(useWorkspaceLayoutStore.getState())).kind === "split";
}
