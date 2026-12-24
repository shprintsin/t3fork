import { scopedThreadKey } from "@t3tools/client-runtime/environment";

import type { DraftId } from "../composerDraftStore";
import type { ThreadRouteTarget } from "../threadRoutes";

/** Every pane renders a live thread, so a tab caps how many it keeps mounted. */
export const MAX_PANES_PER_TAB = 12;
const MIN_SPLIT_RATIO = 0.15;

export type SplitDirection = "row" | "column";
export type PaneDirection = "left" | "right" | "up" | "down";
/** Where a dragged pane or thread lands on a pane: beside one of its edges, or in its place. */
export type PaneDropZone = PaneDirection | "center";

/** Colors a window's title can take; a window without one uses the theme's accent. */
export const PANE_COLORS = {
  teal: "#5EEAD4",
  amber: "#F59E0B",
  rose: "#FB7185",
  violet: "#A78BFA",
  sky: "#7DD3FC",
  lime: "#A3E635",
  orange: "#FB923C",
  stone: "#A8A29E",
} as const;
export type PaneColor = keyof typeof PANE_COLORS;

/** A window's title color, or the theme's accent when it has none. */
export function paneColorValue(color: PaneColor | undefined): string {
  return color ? PANE_COLORS[color] : "var(--color-primary)";
}

export function isPaneColor(value: unknown): value is PaneColor {
  return typeof value === "string" && Object.hasOwn(PANE_COLORS, value);
}

/** A pane shows one thread, or, with no target, whatever page the route shows while it has focus. */
export interface WorkspacePane {
  readonly kind: "pane";
  readonly id: string;
  readonly target: ThreadRouteTarget | null;
  readonly color?: PaneColor;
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
  /** Shown alone over the others while it has focus. */
  readonly zoomedPaneId?: string;
  /**
   * Folded into the strip under the tab. They keep their place in the tree, so the panes beside
   * them take their space and give it back, at the old size, when they are restored.
   */
  readonly minimizedPaneIds?: readonly string[];
  /** Keep their thread: a thread opened while one has focus lands in another pane. */
  readonly pinnedPaneIds?: readonly string[];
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

/** A screen (a tab) holds up to this many windows; the next one opens a new screen. */
export const WINDOWS_PER_SCREEN = 4;
/** Screens are wider than tall; a window splits along its longer side on a screen of this shape. */
const SCREEN_ASPECT = 16 / 10;

/** Drops the empty windows of a saved screen, keeping one when the screen has nothing else. */
export function compactScreen(tab: WorkspaceTab): WorkspaceTab {
  const panes = listPanes(tab.root);
  const keep = panes.find((pane) => pane.target !== null) ?? panes[0]!;
  const root = mapNode(tab.root, (node) =>
    node.kind === "pane" && node.target === null && node !== keep ? null : node,
  );
  if (root === null || root === tab.root) return tab;
  const focusedPaneId =
    findPane(root, tab.focusedPaneId) !== null ? tab.focusedPaneId : listPanes(root)[0]!.id;
  return withLayout(tab, root, focusedPaneId);
}

export function createLayout(newId: () => string): WorkspaceLayout {
  const tab = createTab(newId);
  return { tabs: [tab], activeTabId: tab.id };
}

/**
 * A new window fills an empty window of the last screen, or joins it by halving its largest window
 * (one full window, then side by side, then a 2x2 grid). A full last screen gets a new screen after
 * it. The new window gets focus.
 */
export function openWindow(
  layout: WorkspaceLayout,
  target: ThreadRouteTarget | null,
  newId: () => string,
): WorkspaceLayout {
  const last = layout.tabs.at(-1)!;
  const free = listPanes(last.root).find((pane) => pane.target === null);
  const pane: WorkspacePane = free ? { ...free, target } : { kind: "pane", id: newId(), target };
  const root = joinScreen(last.root, pane, newId);
  if (root !== null) {
    return updateTab(activateTab(layout, last.id), last.id, (tab) =>
      withLayout(tab, root, pane.id),
    );
  }
  const screen = createTab(newId, target);
  return { tabs: [...layout.tabs, screen], activeTabId: screen.id };
}

/** Puts a window in a screen's empty window or in half of its largest one; null when it is full. */
function joinScreen(
  root: WorkspaceNode,
  pane: WorkspacePane,
  newId: () => string,
  limit = WINDOWS_PER_SCREEN,
): WorkspaceNode | null {
  const panes = listPanes(root);
  const free = panes.find((candidate) => candidate.target === null);
  if (free) return mapNode(root, (node) => (node === free ? pane : node));
  if (panes.length >= limit) return null;
  const largest = paneRects(root).reduce((best, rect) =>
    rect.width * rect.height > best.width * best.height + EPSILON ? rect : best,
  );
  const side = largest.width * SCREEN_ASPECT >= largest.height ? "right" : "down";
  return placeBeside(root, largest.paneId, pane, side, newId);
}

/** A thread some window shows, on any screen. */
export interface OpenWindow {
  readonly key: string;
  readonly color?: PaneColor;
  /** On the active screen, and not minimized or covered by a zoomed window. */
  readonly visible: boolean;
}

export function openWindows(layout: WorkspaceLayout): OpenWindow[] {
  return layout.tabs.flatMap((tab) => {
    const zoomed = zoomedPane(tab);
    const shown = new Set(
      tab.id !== layout.activeTabId
        ? []
        : zoomed !== null
          ? [zoomed]
          : listPanes(visibleRoot(tab)).map((pane) => pane.id),
    );
    return listPanes(tab.root).flatMap((pane) => {
      const key = targetKey(pane.target);
      if (key === null) return [];
      return [{ key, visible: shown.has(pane.id), ...(pane.color ? { color: pane.color } : {}) }];
    });
  });
}

/**
 * Leaves one window per thread: the one in view, else one that is not minimized. Layouts saved
 * before a dropped thread moved across screens can show a thread twice.
 */
export function uniqueWindows(layout: WorkspaceLayout): WorkspaceLayout {
  const kept = new Map<string, string>();
  const byActive = layout.tabs.toSorted(
    (a, b) => Number(b.id === layout.activeTabId) - Number(a.id === layout.activeTabId),
  );
  const keep = (pane: WorkspacePane) => {
    const key = targetKey(pane.target);
    if (key !== null && !kept.has(key)) kept.set(key, pane.id);
  };
  for (const tab of byActive) listPanes(visibleRoot(tab)).forEach(keep);
  for (const tab of byActive) minimizedPanes(tab).forEach(keep);
  const tabs = layout.tabs.flatMap((tab) => {
    let left: WorkspaceTab | null = tab;
    for (const pane of listPanes(tab.root)) {
      const key = targetKey(pane.target);
      if (left !== null && key !== null && kept.get(key) !== pane.id) {
        left = closePane(left, pane.id);
      }
    }
    return left === null ? [] : [left];
  });
  const activeTabId = tabs.some((tab) => tab.id === layout.activeTabId)
    ? layout.activeTabId
    : tabs[0]!.id;
  return { tabs, activeTabId };
}

/** Shows the screen holding a pane and focuses the pane there. */
export function focusWindow(layout: WorkspaceLayout, paneId: string): WorkspaceLayout {
  const tab = layout.tabs.find((candidate) => findPane(candidate.root, paneId) !== null);
  if (!tab) return layout;
  return updateTab(activateTab(layout, tab.id), tab.id, (current) => focusPane(current, paneId));
}

export function dropWindow(
  layout: WorkspaceLayout,
  paneId: string,
  targetId: string,
  zone: PaneDropZone,
  newId: () => string,
): WorkspaceLayout {
  const from = layout.tabs.find((tab) => findPane(tab.root, paneId));
  const to = layout.tabs.find((tab) => findPane(tab.root, targetId));
  if (!from || !to || paneId === targetId) return layout;
  if (from === to)
    return updateTab(layout, to.id, (tab) => dropPane(tab, paneId, targetId, zone, newId));
  if (zone === "center") return swapWindows(layout, paneId, targetId);
  if (listPanes(to.root).length >= MAX_PANES_PER_TAB) return layout;
  const pane = findPane(from.root, paneId)!;
  const root = placeBeside(to.root, targetId, pane, zone, newId);
  if (!root) return layout;
  const source = closePane(from, paneId) ?? { ...createTab(newId), id: from.id };
  const destination = withLayout(inheritPin(to, from, paneId), root, paneId);
  return {
    ...layout,
    tabs: layout.tabs.map((tab) => (tab === from ? source : tab === to ? destination : tab)),
  };
}

function inheritPin(to: WorkspaceTab, from: WorkspaceTab, id: string) {
  return from.pinnedPaneIds?.includes(id)
    ? { ...to, pinnedPaneIds: [...(to.pinnedPaneIds ?? []), id] }
    : to;
}

/** Trades the slots of two windows, on one screen or across two; each screen keeps a focus. */
export function swapWindows(
  layout: WorkspaceLayout,
  paneId: string,
  otherId: string,
): WorkspaceLayout {
  const from = layout.tabs.find((tab) => findPane(tab.root, paneId) !== null);
  const to = layout.tabs.find((tab) => findPane(tab.root, otherId) !== null);
  if (!from || !to || paneId === otherId) return layout;
  if (from.id === to.id) {
    const swapped = swapPanes(from, paneId, otherId);
    return updateTab(layout, from.id, () => withLayout(swapped, swapped.root, from.focusedPaneId));
  }
  const pane = findPane(from.root, paneId)!;
  const other = findPane(to.root, otherId)!;
  const place = (tab: WorkspaceTab, out: WorkspacePane, into: WorkspacePane): WorkspaceTab => {
    const root = mapNode(tab.root, (node) => (node === out ? into : node)) ?? tab.root;
    return withLayout(
      inheritPin(tab, tab === from ? to : from, into.id),
      root,
      tab.focusedPaneId === out.id ? into.id : tab.focusedPaneId,
    );
  };
  return {
    ...layout,
    tabs: layout.tabs.map((tab) =>
      tab.id === from.id
        ? place(tab, pane, other)
        : tab.id === to.id
          ? place(tab, other, pane)
          : tab,
    ),
  };
}

export function setPaneColor(
  tab: WorkspaceTab,
  paneId: string,
  color: PaneColor | null,
): WorkspaceTab {
  const root = mapNode(tab.root, (node) => {
    if (node.kind !== "pane" || node.id !== paneId) return node;
    const { color: _previous, ...rest } = node;
    return color === null ? rest : { ...rest, color };
  });
  return root === null ? tab : { ...tab, root };
}

/** Moves one screen over; the ends do not wrap, so a swipe never jumps across the strip. */
export function stepTab(layout: WorkspaceLayout, step: 1 | -1): WorkspaceLayout {
  const index = layout.tabs.findIndex((tab) => tab.id === layout.activeTabId);
  const next = layout.tabs[index + step];
  return next ? activateTab(layout, next.id) : layout;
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

/**
 * A layout change ends the zoom, so a new or moved pane is never hidden behind it. The focused
 * pane is never minimized, so focusing a minimized pane restores it.
 */
/** Windows that share a screen take colors no other window there has, so each one stands out. */
function colorPanes(root: WorkspaceNode): WorkspaceNode {
  const panes = listPanes(root);
  if (panes.length < 2 || panes.every((pane) => pane.color !== undefined)) return root;
  const taken = new Set(panes.flatMap((pane) => (pane.color === undefined ? [] : [pane.color])));
  const free = (Object.keys(PANE_COLORS) as PaneColor[]).filter((color) => !taken.has(color));
  return (
    mapNode(root, (node) => {
      if (node.kind !== "pane" || node.color !== undefined) return node;
      const color = free.shift();
      return color === undefined ? node : { ...node, color };
    }) ?? root
  );
}

function withLayout(
  tab: WorkspaceTab,
  layoutRoot: WorkspaceNode,
  focusedPaneId: string,
): WorkspaceTab {
  const root = colorPanes(layoutRoot);
  const minimizedPaneIds = (tab.minimizedPaneIds ?? []).filter(
    (paneId) => paneId !== focusedPaneId && findPane(root, paneId) !== null,
  );
  const pinnedPaneIds = (tab.pinnedPaneIds ?? []).filter(
    (paneId) => findPane(root, paneId) !== null,
  );
  return {
    id: tab.id,
    root,
    focusedPaneId,
    ...(minimizedPaneIds.length > 0 ? { minimizedPaneIds } : {}),
    ...(pinnedPaneIds.length > 0 ? { pinnedPaneIds } : {}),
  };
}

export function isPanePinned(tab: WorkspaceTab, paneId: string): boolean {
  return tab.pinnedPaneIds?.includes(paneId) === true;
}

export function togglePanePin(tab: WorkspaceTab, paneId: string): WorkspaceTab {
  if (findPane(tab.root, paneId) === null) return tab;
  const others = (tab.pinnedPaneIds ?? []).filter((id) => id !== paneId);
  const pinnedPaneIds = isPanePinned(tab, paneId) ? others : [...others, paneId];
  const { pinnedPaneIds: _previous, ...rest } = tab;
  return pinnedPaneIds.length > 0 ? { ...rest, pinnedPaneIds } : rest;
}

/** The tree as laid out on screen: minimized panes drop out and their neighbours take the space. */
export function visibleRoot(tab: WorkspaceTab): WorkspaceNode {
  const minimized = new Set(tab.minimizedPaneIds);
  if (minimized.size === 0) return tab.root;
  return (
    mapNode(tab.root, (node) => (node.kind === "pane" && minimized.has(node.id) ? null : node)) ??
    tab.root
  );
}

export function minimizedPanes(tab: WorkspaceTab): WorkspacePane[] {
  const minimized = new Set(tab.minimizedPaneIds);
  return listPanes(tab.root).filter((pane) => minimized.has(pane.id));
}

/** Folds a pane into the tab's strip; the last pane on screen stays. */
export function minimizePane(tab: WorkspaceTab, paneId: string): WorkspaceTab {
  const shown = visibleRoot(tab);
  if (shown.kind === "pane" || findPane(shown, paneId) === null) return tab;
  const focusedPaneId =
    tab.focusedPaneId === paneId ? listPanes(siblingOf(shown, paneId)!)[0]!.id : tab.focusedPaneId;
  return {
    ...withLayout(tab, tab.root, focusedPaneId),
    minimizedPaneIds: [...(tab.minimizedPaneIds ?? []), paneId],
  };
}

/** The zoomed pane, while it still has focus and has others to cover. */
export function zoomedPane(tab: WorkspaceTab): string | null {
  const zoomed = tab.zoomedPaneId;
  return zoomed !== undefined && zoomed === tab.focusedPaneId && visibleRoot(tab).kind === "split"
    ? zoomed
    : null;
}

export function toggleZoom(tab: WorkspaceTab): WorkspaceTab {
  if (zoomedPane(tab) !== null) return withLayout(tab, tab.root, tab.focusedPaneId);
  if (visibleRoot(tab).kind === "pane") return tab;
  return { ...tab, zoomedPaneId: tab.focusedPaneId };
}

export function focusPane(tab: WorkspaceTab, paneId: string): WorkspaceTab {
  if (tab.focusedPaneId === paneId || findPane(tab.root, paneId) === null) return tab;
  return withLayout(tab, tab.root, paneId);
}

function placeBeside(
  root: WorkspaceNode,
  targetId: string,
  pane: WorkspacePane,
  side: PaneDirection,
  newId: () => string,
  ratio = 0.5,
): WorkspaceNode | null {
  const direction: SplitDirection = side === "left" || side === "right" ? "row" : "column";
  const before = side === "left" || side === "up";
  return mapNode(root, (node) =>
    node.id === targetId
      ? {
          kind: "split",
          id: newId(),
          direction,
          ratio,
          first: before ? pane : node,
          second: before ? node : pane,
        }
      : node,
  );
}

export function splitPane(
  tab: WorkspaceTab,
  paneId: string,
  direction: SplitDirection,
  newId: () => string,
): WorkspaceTab {
  if (listPanes(tab.root).length >= MAX_PANES_PER_TAB) return tab;
  const added: WorkspacePane = { kind: "pane", id: newId(), target: null };
  const root = placeBeside(tab.root, paneId, added, direction === "row" ? "right" : "down", newId);
  if (root === null || root === tab.root) return tab;
  return withLayout(tab, root, added.id);
}

/** Drops a pane on another: beside the edge it was dropped on, or trading places in the center. */
export function dropPane(
  tab: WorkspaceTab,
  paneId: string,
  targetId: string,
  zone: PaneDropZone,
  newId: () => string,
): WorkspaceTab {
  const pane = findPane(tab.root, paneId);
  if (pane === null || paneId === targetId || findPane(tab.root, targetId) === null) return tab;
  if (zone === "center") return swapPanes(tab, paneId, targetId);
  const detached = mapNode(tab.root, (node) => (node === pane ? null : node));
  if (detached === null) return tab;
  const root = placeBeside(detached, targetId, pane, zone, newId);
  return root === null ? tab : withLayout(tab, root, paneId);
}

/**
 * Opens a thread dropped on a pane: in that pane for the center, else in a new pane beside the edge.
 * A thread the tab already shows moves with its pane; a full tab opens it in the target pane.
 */
export function dropThread(
  tab: WorkspaceTab,
  target: ThreadRouteTarget,
  targetId: string,
  zone: PaneDropZone,
  newId: () => string,
): WorkspaceTab {
  if (findPane(tab.root, targetId) === null) return tab;
  const key = targetKey(target);
  const shown = listPanes(tab.root).find((pane) => targetKey(pane.target) === key);
  if (shown) {
    return shown.id === targetId
      ? focusPane(tab, targetId)
      : dropPane(tab, shown.id, targetId, zone, newId);
  }
  if (zone === "center" || listPanes(tab.root).length >= MAX_PANES_PER_TAB) {
    const root = setPaneTarget(tab, targetId, target).root;
    return withLayout(tab, root, targetId);
  }
  const added: WorkspacePane = { kind: "pane", id: newId(), target };
  const root = placeBeside(tab.root, targetId, added, zone, newId);
  return root === null ? tab : withLayout(tab, root, added.id);
}

/**
 * Drops a thread on a pane of any screen. A window that shows the thread on another screen moves
 * here, so the thread never has two; a screen it leaves empty goes away.
 */
export function dropThreadWindow(
  layout: WorkspaceLayout,
  target: ThreadRouteTarget,
  targetId: string,
  zone: PaneDropZone,
  newId: () => string,
): WorkspaceLayout {
  const to = layout.tabs.find((tab) => findPane(tab.root, targetId) !== null);
  if (!to) return layout;
  const shown = findWindow(layout, targetKey(target)!);
  const from = shown && layout.tabs.find((tab) => findPane(tab.root, shown.id) !== null);
  if (!shown || !from || from === to) {
    return updateTab(layout, to.id, (tab) => dropThread(tab, target, targetId, zone, newId));
  }
  return withoutEmptied(
    focusWindow(dropWindow(layout, shown.id, targetId, zone, newId), shown.id),
    from.id,
  );
}

/** Closes the empty windows of a screen that a window left, and the screen when it has no others. */
export function withoutEmptied(layout: WorkspaceLayout, tabId: string): WorkspaceLayout {
  if (layout.activeTabId === tabId) return layout;
  return {
    ...layout,
    tabs: layout.tabs.flatMap((tab) => {
      if (tab.id !== tabId) return [tab];
      const left = compactScreen(tab);
      return listPanes(left.root).every((pane) => pane.target === null) ? [] : [left];
    }),
  };
}

/**
 * Moves a window to another screen, into an empty window there or half of the largest, or to a new
 * screen after the last. The screen it leaves empty goes away.
 */
export function moveToScreen(
  layout: WorkspaceLayout,
  paneId: string,
  tabId: string | null,
  newId: () => string,
): WorkspaceLayout {
  const from = layout.tabs.find((tab) => findPane(tab.root, paneId) !== null);
  if (!from) return layout;
  if (from.id === tabId) return focusWindow(layout, paneId);
  const pane = findPane(from.root, paneId)!;
  const left = closePane(from, paneId);
  if (tabId === null && left === null) return layout;
  const screen: WorkspaceTab = { id: newId(), root: pane, focusedPaneId: paneId };
  const to = tabId === null ? screen : layout.tabs.find((tab) => tab.id === tabId);
  const root = to && (tabId === null ? pane : joinScreen(to.root, pane, newId, MAX_PANES_PER_TAB));
  if (!to || !root) return layout;
  const moved = withLayout(inheritPin(to, from, paneId), root, paneId);
  return {
    tabs: [...layout.tabs, ...(tabId === null ? [screen] : [])].flatMap((tab) =>
      tab === from ? (left === null ? [] : [left]) : tab === to ? [moved] : [tab],
    ),
    activeTabId: to.id,
  };
}

/** Points the windows that `isDraftOf` picks at the thread their draft became. */
export function retargetDrafts(
  layout: WorkspaceLayout,
  target: ThreadRouteTarget,
  isDraftOf: (draftId: DraftId, paneId: string) => boolean,
): WorkspaceLayout {
  const stale = layout.tabs
    .flatMap((tab) => listPanes(tab.root))
    .filter((pane) => pane.target?.kind === "draft" && isDraftOf(pane.target.draftId, pane.id));
  if (stale.length === 0) return layout;
  const ids = new Set(stale.map((pane) => pane.id));
  return {
    ...layout,
    tabs: layout.tabs.map((tab) => ({
      ...tab,
      root:
        mapNode(tab.root, (node) =>
          node.kind === "pane" && ids.has(node.id) ? { ...node, target } : node,
        ) ?? tab.root,
    })),
  };
}

/**
 * Makes room for a thread about to open where a "new thread" button was dropped: an empty pane
 * beside the edge, or the target pane emptied for the center or when the tab is full. Focused,
 * so the opening thread lands in it.
 */
export function emptyPaneAt(
  tab: WorkspaceTab,
  targetId: string,
  zone: PaneDropZone,
  newId: () => string,
): WorkspaceTab {
  if (findPane(tab.root, targetId) === null) return tab;
  if (zone === "center" || listPanes(tab.root).length >= MAX_PANES_PER_TAB) {
    return withLayout(tab, setPaneTarget(tab, targetId, null).root, targetId);
  }
  const added: WorkspacePane = { kind: "pane", id: newId(), target: null };
  const root = placeBeside(tab.root, targetId, added, zone, newId);
  return root === null ? tab : withLayout(tab, root, added.id);
}

/** Removes a pane; null when it was the tab's last one. Focus moves to the pane that took its place. */
export function closePane(tab: WorkspaceTab, paneId: string): WorkspaceTab | null {
  if (findPane(tab.root, paneId) === null) return tab;
  const root = mapNode(tab.root, (node) =>
    node.kind === "pane" && node.id === paneId ? null : node,
  );
  if (root === null) return null;
  const sibling = siblingOf(tab.root, paneId) ?? root;
  const minimized = new Set(tab.minimizedPaneIds);
  const successor =
    listPanes(sibling).find((pane) => !minimized.has(pane.id)) ??
    listPanes(root).find((pane) => !minimized.has(pane.id)) ??
    listPanes(sibling)[0]!;
  const focusedPaneId = tab.focusedPaneId === paneId ? successor.id : tab.focusedPaneId;
  return withLayout(tab, root, focusedPaneId);
}

function parentOf(node: WorkspaceNode, paneId: string): WorkspaceSplit | null {
  if (node.kind === "pane") return null;
  if (node.first.id === paneId || node.second.id === paneId) return node;
  return parentOf(node.first, paneId) ?? parentOf(node.second, paneId);
}

function siblingOf(node: WorkspaceNode, paneId: string): WorkspaceNode | null {
  const parent = parentOf(node, paneId);
  if (parent === null) return null;
  return parent.first.id === paneId ? parent.second : parent.first;
}

/** A window closed on purpose, with what it takes to put it back where it was. */
export interface ClosedPane {
  readonly kind: "pane";
  readonly pane: WorkspacePane;
  readonly pinned: boolean;
  readonly tabId: string;
  /** What stood beside it: the node that took its space, then the windows inside that node. */
  readonly beside: readonly string[];
  readonly side: PaneDirection;
  readonly ratio: number;
}

export interface ClosedScreen {
  readonly kind: "screen";
  readonly tab: WorkspaceTab;
  readonly index: number;
}

export type ClosedWindow = ClosedPane | ClosedScreen;

/** What closing a screen takes away; null when it only holds empty windows. */
export function closedScreen(layout: WorkspaceLayout, tabId: string): ClosedWindow | null {
  const index = layout.tabs.findIndex((tab) => tab.id === tabId);
  const tab = layout.tabs[index];
  if (!tab || listPanes(tab.root).every((pane) => pane.target === null)) return null;
  return { kind: "screen", tab, index };
}

/** What closing a window of the active screen takes away; its last window takes the screen along. */
export function closedPane(layout: WorkspaceLayout, paneId: string): ClosedWindow | null {
  const tab = activeTab(layout);
  const pane = findPane(tab.root, paneId);
  if (pane === null || pane.target === null) return null;
  const parent = parentOf(tab.root, paneId);
  if (parent === null) return closedScreen(layout, tab.id);
  const before = parent.first === pane;
  const sibling = before ? parent.second : parent.first;
  const row = parent.direction === "row";
  return {
    kind: "pane",
    pane,
    pinned: isPanePinned(tab, paneId),
    tabId: tab.id,
    beside: [sibling.id, ...listPanes(sibling).map((shown) => shown.id)],
    side: before ? (row ? "left" : "up") : row ? "right" : "down",
    ratio: parent.ratio,
  };
}

/**
 * Puts a closed window back beside its old neighbour, else in the active screen, else in a screen
 * of its own. A thread that some window shows by now takes focus there instead.
 */
export function reopenClosed(
  layout: WorkspaceLayout,
  closed: ClosedWindow,
  newId: () => string,
): WorkspaceLayout {
  const panes = layout.tabs.flatMap((tab) => listPanes(tab.root));
  const ids = new Set(panes.map((pane) => pane.id));
  const key = (pane: WorkspacePane) => targetKey(pane.target);
  const shown = (pane: WorkspacePane) =>
    pane.target === null ? undefined : panes.find((other) => key(other) === key(pane));

  if (closed.kind === "screen") {
    const root = mapNode(closed.tab.root, (node) =>
      node.kind === "pane" && (ids.has(node.id) || shown(node)) ? null : node,
    );
    if (root === null || listPanes(root).every((pane) => pane.target === null)) {
      const open = listPanes(closed.tab.root).map(shown).find(Boolean);
      return open ? focusWindow(layout, open.id) : layout;
    }
    const taken = layout.tabs.some((tab) => tab.id === closed.tab.id);
    const focused = findPane(root, closed.tab.focusedPaneId) ?? listPanes(root)[0]!;
    const screen = withLayout(
      taken ? { ...closed.tab, id: newId() } : closed.tab,
      root,
      focused.id,
    );
    // Closing the last screen left an empty one in its place.
    const tabs = panes.length === 1 && panes[0]!.target === null ? [] : [...layout.tabs];
    tabs.splice(closed.index, 0, screen);
    return { tabs, activeTabId: screen.id };
  }

  const open = shown(closed.pane);
  if (open) return focusWindow(layout, open.id);
  const pane = ids.has(closed.pane.id) ? { ...closed.pane, id: newId() } : closed.pane;
  const pinned = closed.pinned ? [pane.id] : [];
  const show = (tab: WorkspaceTab, root: WorkspaceNode) =>
    updateTab(activateTab(layout, tab.id), tab.id, () =>
      withLayout(
        { ...tab, pinnedPaneIds: [...(tab.pinnedPaneIds ?? []), ...pinned] },
        root,
        pane.id,
      ),
    );
  const home = layout.tabs.find((tab) => tab.id === closed.tabId);
  if (home && listPanes(home.root).length < MAX_PANES_PER_TAB) {
    for (const nodeId of closed.beside) {
      const root = placeBeside(home.root, nodeId, pane, closed.side, newId, closed.ratio);
      if (root !== null && root !== home.root) return show(home, root);
    }
  }
  const active = activeTab(layout);
  const root = joinScreen(active.root, pane, newId);
  if (root !== null) return show(active, root);
  return addTab(layout, {
    id: newId(),
    root: pane,
    focusedPaneId: pane.id,
    ...(closed.pinned ? { pinnedPaneIds: pinned } : {}),
  });
}

/** The same screens under new ids, so two workspaces never share a window. */
export function copyLayout(layout: WorkspaceLayout, newId: () => string): WorkspaceLayout {
  const ids = new Map<string, string>();
  const fresh = (id: string) => {
    const known = ids.get(id);
    if (known !== undefined) return known;
    const next = newId();
    ids.set(id, next);
    return next;
  };
  const copy = (node: WorkspaceNode): WorkspaceNode =>
    node.kind === "pane"
      ? { ...node, id: fresh(node.id) }
      : { ...node, id: fresh(node.id), first: copy(node.first), second: copy(node.second) };
  return {
    tabs: layout.tabs.map((tab) => ({
      id: fresh(tab.id),
      root: copy(tab.root),
      focusedPaneId: fresh(tab.focusedPaneId),
      ...(tab.zoomedPaneId ? { zoomedPaneId: fresh(tab.zoomedPaneId) } : {}),
      ...(tab.minimizedPaneIds ? { minimizedPaneIds: tab.minimizedPaneIds.map(fresh) } : {}),
      ...(tab.pinnedPaneIds ? { pinnedPaneIds: tab.pinnedPaneIds.map(fresh) } : {}),
    })),
    activeTabId: fresh(layout.activeTabId),
  };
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
  return root === null ? tab : withLayout(tab, root, paneId);
}

export function resizeSplit(tab: WorkspaceTab, splitId: string, ratio: number): WorkspaceTab {
  const clamped = Math.min(1 - MIN_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio));
  const root = mapNode(tab.root, (node) =>
    node.kind === "split" && node.id === splitId ? { ...node, ratio: clamped } : node,
  );
  return root === null ? tab : { ...tab, root };
}

function findSplit(node: WorkspaceNode, splitId: string): WorkspaceSplit | null {
  if (node.kind === "pane") return null;
  if (node.id === splitId) return node;
  return findSplit(node.first, splitId) ?? findSplit(node.second, splitId);
}

function containsPane(node: WorkspaceNode, paneId: string): boolean {
  return findPane(node, paneId) !== null;
}

/**
 * A divider two perpendicular splits share, as in a 2x2 grid, becomes two that move alone: the
 * grid turns from rows of columns into columns of rows (or back). Returns the split that now holds
 * `paneId` across the old divider, or the split itself when its divider is not shared.
 */
export function unshareSplit(
  tab: WorkspaceTab,
  splitId: string,
  paneId: string,
  newId: () => string,
): { readonly tab: WorkspaceTab; readonly splitId: string } {
  // The grid on screen is not the tree while panes are minimized, so dividers stay shared then.
  if (tab.minimizedPaneIds?.length) return { tab, splitId };
  const split = findSplit(tab.root, splitId);
  const { first, second } = split ?? {};
  if (
    !split ||
    first?.kind !== "split" ||
    second?.kind !== "split" ||
    first.direction === split.direction ||
    second.direction === split.direction
  ) {
    return { tab, splitId };
  }
  const near: WorkspaceSplit = {
    kind: "split",
    id: newId(),
    direction: split.direction,
    ratio: split.ratio,
    first: first.first,
    second: second.first,
  };
  const far: WorkspaceSplit = {
    kind: "split",
    id: newId(),
    direction: split.direction,
    ratio: split.ratio,
    first: first.second,
    second: second.second,
  };
  const transposed: WorkspaceSplit = {
    kind: "split",
    id: split.id,
    direction: first.direction,
    ratio: first.ratio,
    first: near,
    second: far,
  };
  const root = mapNode(tab.root, (node) => (node === split ? transposed : node));
  if (root === null) return { tab, splitId };
  return {
    tab: { ...tab, root },
    splitId: containsPane(near, paneId) ? near.id : far.id,
  };
}

const KEYBOARD_RESIZE_STEP = 0.05;

/** Moves the divider nearest the focused pane on that side's axis, toward the arrow. */
export function resizeFocusedPane(
  tab: WorkspaceTab,
  direction: PaneDirection,
  newId: () => string,
): WorkspaceTab {
  const axis: SplitDirection = direction === "left" || direction === "right" ? "row" : "column";
  const paneId = tab.focusedPaneId;
  const deepest = (node: WorkspaceNode): WorkspaceSplit | null => {
    if (node.kind === "pane" || !containsPane(node, paneId)) return null;
    const inner = deepest(node.first) ?? deepest(node.second);
    return inner ?? (node.direction === axis ? node : null);
  };
  const found = deepest(visibleRoot(tab));
  if (found === null) return tab;
  const unshared = unshareSplit(tab, found.id, paneId, newId);
  const split = findSplit(unshared.tab.root, unshared.splitId);
  if (split === null) return tab;
  const step =
    direction === "right" || direction === "down" ? KEYBOARD_RESIZE_STEP : -KEYBOARD_RESIZE_STEP;
  return resizeSplit(unshared.tab, split.id, split.ratio + step);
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
  const rects = paneRects(visibleRoot(tab));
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

function findWindow(layout: WorkspaceLayout, key: string): WorkspacePane | null {
  for (const tab of layout.tabs) {
    const shown = listPanes(tab.root).find((pane) => targetKey(pane.target) === key);
    if (shown) return shown;
  }
  return null;
}

/**
 * The route changed: a thread some window already shows takes focus there, on whatever screen.
 * An empty window or a new thread's window takes the target in place; a window showing a thread
 * keeps it, and the target opens in a new window.
 */
export function applyRouteTarget(
  layout: WorkspaceLayout,
  target: ThreadRouteTarget | null,
  newId: () => string,
): WorkspaceLayout {
  const tab = activeTab(layout);
  const key = targetKey(target);
  const focused = focusedPane(tab);
  if (targetKey(focused.target) === key) return layout;
  const existing = key === null ? null : findWindow(layout, key);
  if (existing) return focusWindow(layout, existing.id);
  const pinned = isPanePinned(tab, focused.id);
  if (target === null) {
    return pinned
      ? layout
      : updateTab(layout, tab.id, (current) => setPaneTarget(current, focused.id, null));
  }
  if (!pinned && focused.target?.kind !== "server") {
    return updateTab(layout, tab.id, (current) => setPaneTarget(current, focused.id, target));
  }
  return openWindow(layout, target, newId);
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

/**
 * Takes in a thread handed over by another app window: focuses it where it is already shown, fills
 * an empty focused window, or opens it in a new window.
 */
export function adoptThread(
  layout: WorkspaceLayout,
  target: ThreadRouteTarget,
  newId: () => string,
): WorkspaceLayout {
  const shown = findWindow(layout, targetKey(target)!);
  if (shown) return focusWindow(layout, shown.id);
  const tab = activeTab(layout);
  const focused = focusedPane(tab);
  if (focused.target === null) {
    return updateTab(layout, tab.id, (current) =>
      dropThread(current, target, focused.id, "center", newId),
    );
  }
  return openWindow(layout, target, newId);
}
