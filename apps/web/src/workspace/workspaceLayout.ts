import { scopedThreadKey } from "@t3tools/client-runtime/environment";

import type { ThreadRouteTarget } from "../threadRoutes";

export const MAX_PANES_PER_TAB = 4;
const MIN_SPLIT_RATIO = 0.15;

export type SplitDirection = "row" | "column";
export type PaneDirection = "left" | "right" | "up" | "down";

/** A pane shows one thread, or, with no target, whatever page the route shows while it has focus. */
export interface WorkspacePane {
  readonly kind: "pane";
  readonly id: string;
  readonly target: ThreadRouteTarget | null;
}

export interface WorkspaceSplit {
  readonly kind: "split";
  readonly id: string;
  readonly direction: SplitDirection;
  /** Share of the split that `first` takes. */
  readonly ratio: number;
  readonly first: WorkspaceNode;
  readonly second: WorkspaceNode;
}

export type WorkspaceNode = WorkspacePane | WorkspaceSplit;

export interface WorkspaceTab {
  readonly id: string;
  readonly root: WorkspaceNode;
  readonly focusedPaneId: string;
}

export interface WorkspaceLayout {
  readonly tabs: readonly WorkspaceTab[];
  readonly activeTabId: string;
}

export interface PaneRect {
  readonly paneId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function targetKey(target: ThreadRouteTarget | null): string | null {
  if (target === null) return null;
  return target.kind === "server" ? scopedThreadKey(target.threadRef) : `draft:${target.draftId}`;
}

export function createTab(
  newId: () => string,
  target: ThreadRouteTarget | null = null,
): WorkspaceTab {
  const pane: WorkspacePane = { kind: "pane", id: newId(), target };
  return { id: newId(), root: pane, focusedPaneId: pane.id };
}

export function createLayout(newId: () => string): WorkspaceLayout {
  const tab = createTab(newId);
  return { tabs: [tab], activeTabId: tab.id };
}

export function listPanes(node: WorkspaceNode): WorkspacePane[] {
  return node.kind === "pane" ? [node] : [...listPanes(node.first), ...listPanes(node.second)];
}

function findPane(node: WorkspaceNode, paneId: string): WorkspacePane | null {
  return listPanes(node).find((pane) => pane.id === paneId) ?? null;
}

export function activeTab(layout: WorkspaceLayout): WorkspaceTab {
  return layout.tabs.find((tab) => tab.id === layout.activeTabId) ?? layout.tabs[0]!;
}

export function focusedPane(tab: WorkspaceTab): WorkspacePane {
  return findPane(tab.root, tab.focusedPaneId) ?? listPanes(tab.root)[0]!;
}

function mapNode(
  node: WorkspaceNode,
  visit: (node: WorkspaceNode) => WorkspaceNode | null,
): WorkspaceNode | null {
  const visited = visit(node);
  if (visited !== node || visited.kind === "pane") return visited;
  const first = mapNode(visited.first, visit);
  const second = mapNode(visited.second, visit);
  if (first === null) return second;
  if (second === null) return first;
  if (first === visited.first && second === visited.second) return visited;
  return { ...visited, first, second };
}

function updateTab(
  layout: WorkspaceLayout,
  tabId: string,
  update: (tab: WorkspaceTab) => WorkspaceTab,
): WorkspaceLayout {
  return {
    ...layout,
    tabs: layout.tabs.map((tab) => (tab.id === tabId ? update(tab) : tab)),
  };
}

export function splitPane(
  tab: WorkspaceTab,
  paneId: string,
  direction: SplitDirection,
  newId: () => string,
): WorkspaceTab {
  if (listPanes(tab.root).length >= MAX_PANES_PER_TAB) return tab;
  const added: WorkspacePane = { kind: "pane", id: newId(), target: null };
  const root = mapNode(tab.root, (node) =>
    node.kind === "pane" && node.id === paneId
      ? { kind: "split", id: newId(), direction, ratio: 0.5, first: node, second: added }
      : node,
  );
  if (root === null || root === tab.root) return tab;
  return { ...tab, root, focusedPaneId: added.id };
}

/** Removes a pane; null when it was the tab's last one. Focus moves to the pane that took its place. */
export function closePane(tab: WorkspaceTab, paneId: string): WorkspaceTab | null {
  if (findPane(tab.root, paneId) === null) return tab;
  const root = mapNode(tab.root, (node) =>
    node.kind === "pane" && node.id === paneId ? null : node,
  );
  if (root === null) return null;
  const sibling = siblingOf(tab.root, paneId) ?? root;
  const focusedPaneId =
    tab.focusedPaneId === paneId ? listPanes(sibling)[0]!.id : tab.focusedPaneId;
  return { ...tab, root, focusedPaneId };
}

function siblingOf(node: WorkspaceNode, paneId: string): WorkspaceNode | null {
  if (node.kind === "pane") return null;
  if (node.first.kind === "pane" && node.first.id === paneId) return node.second;
  if (node.second.kind === "pane" && node.second.id === paneId) return node.first;
  return siblingOf(node.first, paneId) ?? siblingOf(node.second, paneId);
}

function setPaneTarget(
  tab: WorkspaceTab,
  paneId: string,
  target: ThreadRouteTarget | null,
): WorkspaceTab {
  const root = mapNode(tab.root, (node) =>
    node.kind === "pane" && node.id === paneId ? { ...node, target } : node,
  );
  return root === null ? tab : { ...tab, root };
}

/** Trades the places of two panes; the moved pane keeps focus. Panes keep their ids, so nothing remounts. */
export function swapPanes(tab: WorkspaceTab, paneId: string, otherId: string): WorkspaceTab {
  const pane = findPane(tab.root, paneId);
  const other = findPane(tab.root, otherId);
  if (pane === null || other === null || pane === other) return tab;
  const root = mapNode(tab.root, (node) => (node === pane ? other : node === other ? pane : node));
  return root === null ? tab : { ...tab, root, focusedPaneId: paneId };
}

export function resizeSplit(tab: WorkspaceTab, splitId: string, ratio: number): WorkspaceTab {
  const clamped = Math.min(1 - MIN_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio));
  const root = mapNode(tab.root, (node) =>
    node.kind === "split" && node.id === splitId ? { ...node, ratio: clamped } : node,
  );
  return root === null ? tab : { ...tab, root };
}

export function paneRects(
  node: WorkspaceNode,
  rect: Omit<PaneRect, "paneId"> = { x: 0, y: 0, width: 1, height: 1 },
): PaneRect[] {
  if (node.kind === "pane") return [{ paneId: node.id, ...rect }];
  if (node.direction === "row") {
    const firstWidth = rect.width * node.ratio;
    return [
      ...paneRects(node.first, { ...rect, width: firstWidth }),
      ...paneRects(node.second, {
        ...rect,
        x: rect.x + firstWidth,
        width: rect.width - firstWidth,
      }),
    ];
  }
  const firstHeight = rect.height * node.ratio;
  return [
    ...paneRects(node.first, { ...rect, height: firstHeight }),
    ...paneRects(node.second, {
      ...rect,
      y: rect.y + firstHeight,
      height: rect.height - firstHeight,
    }),
  ];
}

const EPSILON = 1e-9;

function overlap(startA: number, sizeA: number, startB: number, sizeB: number): number {
  return Math.min(startA + sizeA, startB + sizeB) - Math.max(startA, startB);
}

/** The pane that touches `paneId`'s edge on that side and shares the most of it. */
export function adjacentPane(
  tab: WorkspaceTab,
  paneId: string,
  direction: PaneDirection,
): string | null {
  const rects = paneRects(tab.root);
  const from = rects.find((rect) => rect.paneId === paneId);
  if (!from) return null;
  let best: { paneId: string; shared: number } | null = null;
  for (const rect of rects) {
    if (rect.paneId === paneId) continue;
    const touches =
      direction === "left"
        ? Math.abs(rect.x + rect.width - from.x) < EPSILON
        : direction === "right"
          ? Math.abs(from.x + from.width - rect.x) < EPSILON
          : direction === "up"
            ? Math.abs(rect.y + rect.height - from.y) < EPSILON
            : Math.abs(from.y + from.height - rect.y) < EPSILON;
    if (!touches) continue;
    const shared =
      direction === "left" || direction === "right"
        ? overlap(from.y, from.height, rect.y, rect.height)
        : overlap(from.x, from.width, rect.x, rect.width);
    if (shared > EPSILON && (best === null || shared > best.shared)) {
      best = { paneId: rect.paneId, shared };
    }
  }
  return best?.paneId ?? null;
}

/**
 * The route changed: show its target in the active tab. A thread another pane of the tab already
 * shows takes focus there instead of opening twice.
 */
export function applyRouteTarget(
  layout: WorkspaceLayout,
  target: ThreadRouteTarget | null,
): WorkspaceLayout {
  const tab = activeTab(layout);
  const key = targetKey(target);
  const focused = focusedPane(tab);
  if (targetKey(focused.target) === key) return layout;
  const existing =
    key === null ? null : listPanes(tab.root).find((pane) => targetKey(pane.target) === key);
  if (existing) {
    return updateTab(layout, tab.id, (current) => ({ ...current, focusedPaneId: existing.id }));
  }
  return updateTab(layout, tab.id, (current) => setPaneTarget(current, focused.id, target));
}

export function updateActiveTab(
  layout: WorkspaceLayout,
  update: (tab: WorkspaceTab) => WorkspaceTab | null,
  newId: () => string,
): WorkspaceLayout {
  const tab = activeTab(layout);
  const next = update(tab);
  if (next === tab) return layout;
  if (next !== null) return updateTab(layout, tab.id, () => next);
  return closeTab(layout, tab.id, newId);
}

export function addTab(layout: WorkspaceLayout, tab: WorkspaceTab): WorkspaceLayout {
  const index = layout.tabs.findIndex((current) => current.id === layout.activeTabId);
  const tabs = [...layout.tabs];
  tabs.splice(index + 1, 0, tab);
  return { tabs, activeTabId: tab.id };
}

/** Closing the last tab leaves one empty tab, so the window never has none. */
export function closeTab(
  layout: WorkspaceLayout,
  tabId: string,
  newId: () => string,
): WorkspaceLayout {
  const index = layout.tabs.findIndex((tab) => tab.id === tabId);
  if (index === -1) return layout;
  const tabs = layout.tabs.filter((tab) => tab.id !== tabId);
  if (tabs.length === 0) return createLayout(newId);
  const activeTabId =
    layout.activeTabId === tabId ? tabs[Math.min(index, tabs.length - 1)]!.id : layout.activeTabId;
  return { tabs, activeTabId };
}

export function activateTab(layout: WorkspaceLayout, tabId: string): WorkspaceLayout {
  if (layout.activeTabId === tabId || !layout.tabs.some((tab) => tab.id === tabId)) return layout;
  return { ...layout, activeTabId: tabId };
}

export function cycleTab(layout: WorkspaceLayout, step: 1 | -1): WorkspaceLayout {
  const index = layout.tabs.findIndex((tab) => tab.id === layout.activeTabId);
  const next = layout.tabs[(index + step + layout.tabs.length) % layout.tabs.length]!;
  return activateTab(layout, next.id);
}

export function moveTab(layout: WorkspaceLayout, tabId: string, toIndex: number): WorkspaceLayout {
  const from = layout.tabs.findIndex((tab) => tab.id === tabId);
  if (from === -1) return layout;
  const tabs = [...layout.tabs];
  const [tab] = tabs.splice(from, 1);
  tabs.splice(Math.max(0, Math.min(toIndex, tabs.length)), 0, tab!);
  return { ...layout, tabs };
}

export interface SplitHandle {
  readonly splitId: string;
  readonly direction: SplitDirection;
  /** The split's own box, in the same unit square as `paneRects`. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
}

export function splitHandles(
  node: WorkspaceNode,
  rect: Omit<PaneRect, "paneId"> = { x: 0, y: 0, width: 1, height: 1 },
): SplitHandle[] {
  if (node.kind === "pane") return [];
  const own: SplitHandle = {
    splitId: node.id,
    direction: node.direction,
    ratio: node.ratio,
    ...rect,
  };
  if (node.direction === "row") {
    const firstWidth = rect.width * node.ratio;
    return [
      own,
      ...splitHandles(node.first, { ...rect, width: firstWidth }),
      ...splitHandles(node.second, {
        ...rect,
        x: rect.x + firstWidth,
        width: rect.width - firstWidth,
      }),
    ];
  }
  const firstHeight = rect.height * node.ratio;
  return [
    own,
    ...splitHandles(node.first, { ...rect, height: firstHeight }),
    ...splitHandles(node.second, {
      ...rect,
      y: rect.y + firstHeight,
      height: rect.height - firstHeight,
    }),
  ];
}
