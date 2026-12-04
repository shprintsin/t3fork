import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadRouteTarget } from "../threadRoutes";
import {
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
  listPanes,
  MAX_PANES_PER_TAB,
  minimizedPanes,
  minimizePane,
  paneRects,
  resizeFocusedPane,
  resizeSplit,
  splitPane,
  swapPanes,
  isPanePinned,
  togglePanePin,
  toggleZoom,
  unshareSplit,
  visibleRoot,
  zoomedPane,
  type WorkspaceLayout,
  type WorkspaceTab,
} from "./workspaceLayout";

const ids = () => {
  let next = 0;
  return () => `id-${++next}`;
};
const thread = (id: string): ThreadRouteTarget => ({
  kind: "server",
  threadRef: scopeThreadRef("env" as EnvironmentId, ThreadId.make(id)),
});
const paneIds = (tab: WorkspaceTab) => listPanes(tab.root).map((pane) => pane.id);

/** A 2x2 grid: left column A over C, right column B over D. */
function grid() {
  const newId = ids();
  let tab = createTab(newId, thread("a"));
  const [a] = paneIds(tab);
  tab = splitPane(tab, a!, "row", newId);
  const b = tab.focusedPaneId;
  tab = splitPane(tab, a!, "column", newId);
  const c = tab.focusedPaneId;
  tab = splitPane(tab, b, "column", newId);
  const d = tab.focusedPaneId;
  return { tab, a: a!, b, c, d, newId };
}

describe("panes", () => {
  it("splits any pane again, up to the pane limit", () => {
    let { tab, newId } = grid();
    expect(listPanes(tab.root)).toHaveLength(4);
    while (listPanes(tab.root).length < MAX_PANES_PER_TAB) {
      const before = tab.focusedPaneId;
      tab = splitPane(tab, before, "row", newId);
      expect(tab.focusedPaneId).not.toBe(before);
    }
    expect(splitPane(tab, tab.focusedPaneId, "row", newId)).toBe(tab);
  });

  it("finds the neighbour on each side", () => {
    const { tab, a, b, c, d } = grid();
    expect(adjacentPane(tab, a, "right")).toBe(b);
    expect(adjacentPane(tab, a, "down")).toBe(c);
    expect(adjacentPane(tab, d, "left")).toBe(c);
    expect(adjacentPane(tab, d, "up")).toBe(b);
    expect(adjacentPane(tab, a, "left")).toBeNull();
  });

  it("closing a pane gives its space to its sibling and moves focus there", () => {
    const { tab, a, b, c, d } = grid();
    const closed = closePane({ ...tab, focusedPaneId: c }, c)!;
    expect(paneIds(closed)).toEqual([a, b, d]);
    expect(closed.focusedPaneId).toBe(a);
    expect(adjacentPane(closed, a, "down")).toBeNull();
    expect(closePane(createTab(ids()), "id-1")).toBeNull();
  });

  it("clamps resizing so no pane collapses", () => {
    const newId = ids();
    const tab = splitPane(createTab(newId), "id-1", "row", newId);
    const root = resizeSplit(tab, "id-4", 0.99).root;
    expect(root.kind === "split" && root.ratio).toBe(0.85);
  });
});

describe("dragging panes", () => {
  it("swaps two panes' places and focuses the moved one", () => {
    const { tab, a, d } = grid();
    const swapped = swapPanes(tab, a, d);
    expect(paneIds(swapped)).toEqual(paneIds(tab).map((id) => (id === a ? d : id === d ? a : id)));
    expect(swapped.focusedPaneId).toBe(a);
    expect(adjacentPane(swapped, a, "left")).not.toBeNull();
    expect(swapPanes(tab, a, a)).toBe(tab);
  });
});

describe("snapping", () => {
  it("moves a dragged pane beside the edge it was dropped on", () => {
    const { tab, a, b, d, newId } = grid();
    const moved = dropPane(tab, d, a, "left", newId);
    expect(paneIds(moved).toSorted()).toEqual(paneIds(tab).toSorted());
    expect(adjacentPane(moved, a, "left")).toBe(d);
    expect(adjacentPane(moved, b, "down")).toBeNull();
    expect(moved.focusedPaneId).toBe(d);
    expect(dropPane(tab, a, a, "right", newId)).toBe(tab);
  });

  it("opens a dropped thread beside the edge, in place at the center, or moves the pane showing it", () => {
    const newId = ids();
    const tab = createTab(newId, thread("a"));
    const [a] = paneIds(tab);
    const beside = dropThread(tab, thread("x"), a!, "down", newId);
    expect(paneIds(beside)).toHaveLength(2);
    expect(adjacentPane(beside, a!, "down")).toBe(beside.focusedPaneId);
    const replaced = dropThread(beside, thread("y"), a!, "center", newId);
    expect(listPanes(replaced.root)[0]?.target).toEqual(thread("y"));
    expect(replaced.focusedPaneId).toBe(a);
    const moved = dropThread(beside, thread("x"), a!, "up", newId);
    expect(paneIds(moved)).toHaveLength(2);
    expect(adjacentPane(moved, a!, "up")).toBe(beside.focusedPaneId);
  });

  it("opens a dropped thread in place when the tab is full", () => {
    const { b, newId, ...start } = grid();
    let tab = start.tab;
    while (listPanes(tab.root).length < MAX_PANES_PER_TAB) {
      tab = splitPane(tab, tab.focusedPaneId, "row", newId);
    }
    const dropped = dropThread(tab, thread("x"), b, "right", newId);
    expect(paneIds(dropped)).toEqual(paneIds(tab));
    expect(listPanes(dropped.root).find((pane) => pane.id === b)?.target).toEqual(thread("x"));
  });
});

describe("independent dividers", () => {
  /** Rows of columns: A | B over C | D, sharing one horizontal divider. */
  function rows() {
    const newId = ids();
    let tab = createTab(newId, thread("a"));
    const [a] = paneIds(tab);
    tab = splitPane(tab, a!, "column", newId);
    const c = tab.focusedPaneId;
    tab = splitPane(tab, a!, "row", newId);
    const b = tab.focusedPaneId;
    tab = splitPane(tab, c, "row", newId);
    const d = tab.focusedPaneId;
    return { tab, a: a!, b, c, d, newId };
  }
  const rect = (tab: WorkspaceTab, paneId: string) =>
    paneRects(tab.root).find((candidate) => candidate.paneId === paneId)!;

  it("splits a shared divider so one side moves alone", () => {
    const { tab, a, b, c, d, newId } = rows();
    const unshared = unshareSplit(tab, tab.root.id, a, newId);
    const moved = resizeSplit(unshared.tab, unshared.splitId, 0.7);
    expect(rect(moved, a).height).toBeCloseTo(0.7);
    expect(rect(moved, c).height).toBeCloseTo(0.3);
    expect(rect(moved, b).height).toBeCloseTo(0.5);
    expect(rect(moved, d).height).toBeCloseTo(0.5);
    expect(paneIds(moved).toSorted()).toEqual(paneIds(tab).toSorted());
  });

  it("moves the focused pane's nearest divider toward the arrow", () => {
    const { tab, a, b, c, newId } = rows();
    const down = resizeFocusedPane({ ...tab, focusedPaneId: a }, "down", newId);
    expect(rect(down, a).height).toBeCloseTo(0.55);
    expect(rect(down, b).height).toBeCloseTo(0.5);
    const left = resizeFocusedPane({ ...tab, focusedPaneId: c }, "left", newId);
    expect(rect(left, c).width).toBeCloseTo(0.45);
    expect(resizeFocusedPane(createTab(newId), "left", newId).root.kind).toBe("pane");
  });
});

describe("zoom", () => {
  it("zooms the focused pane until focus or the layout changes", () => {
    const { tab, a, b, newId } = grid();
    const zoomed = toggleZoom(tab);
    expect(zoomedPane(zoomed)).toBe(tab.focusedPaneId);
    expect(zoomedPane(toggleZoom(zoomed))).toBeNull();
    const refocused = focusPane(focusPane(zoomed, a), tab.focusedPaneId);
    expect(zoomedPane(refocused)).toBeNull();
    expect(zoomedPane(dropPane(zoomed, a, b, "center", newId))).toBeNull();
    const single = createTab(newId);
    expect(toggleZoom(single)).toBe(single);
  });
});

describe("route sync", () => {
  it("opens a navigation in the focused pane, or focuses the pane that already shows it", () => {
    const { tab, a, d, newId } = grid();
    let layout: WorkspaceLayout = { tabs: [tab], activeTabId: tab.id };
    layout = applyRouteTarget(layout, thread("x"), newId);
    const focused = listPanes(activeTab(layout).root).find((pane) => pane.id === d);
    expect(focused?.target).toEqual(thread("x"));
    layout = applyRouteTarget(layout, thread("a"), newId);
    expect(activeTab(layout).focusedPaneId).toBe(a);
    expect(applyRouteTarget(layout, thread("a"), newId)).toBe(layout);
  });
});

describe("adopting a thread from another window", () => {
  it("fills an empty focused pane, then splits beside the focused pane", () => {
    const newId = ids();
    let layout = createLayout(newId);
    layout = adoptThread(layout, thread("x"), newId);
    expect(listPanes(activeTab(layout).root).map((pane) => pane.target)).toEqual([thread("x")]);
    layout = adoptThread(layout, thread("y"), newId);
    const tab = activeTab(layout);
    expect(listPanes(tab.root).map((pane) => pane.target)).toEqual([thread("x"), thread("y")]);
    expect(listPanes(tab.root).find((pane) => pane.id === tab.focusedPaneId)?.target).toEqual(
      thread("y"),
    );
  });

  it("opens a new tab instead of replacing a thread when the tab is full", () => {
    const newId = ids();
    let layout = createLayout(newId);
    for (let index = 0; index < MAX_PANES_PER_TAB; index++) {
      layout = adoptThread(layout, thread(`t${index}`), newId);
    }
    const full = activeTab(layout);
    expect(listPanes(full.root)).toHaveLength(MAX_PANES_PER_TAB);
    layout = adoptThread(layout, thread("x"), newId);
    expect(layout.tabs).toHaveLength(2);
    expect(layout.tabs[0]).toBe(full);
    expect(listPanes(activeTab(layout).root).map((pane) => pane.target)).toEqual([thread("x")]);
  });

  it("focuses the thread where it is already shown, even in another tab", () => {
    const { tab, newId } = grid();
    const other = createTab(newId, thread("x"));
    const layout = adoptThread({ tabs: [tab, other], activeTabId: other.id }, thread("a"), newId);
    expect(layout.activeTabId).toBe(tab.id);
    expect(listPanes(activeTab(layout).root).filter((pane) => pane.target !== null)).toHaveLength(
      1,
    );
    expect(activeTab(layout).focusedPaneId).toBe(paneIds(tab)[0]);
  });
});

describe("tabs", () => {
  it("adds after the active tab, cycles, and never closes the last one", () => {
    const newId = ids();
    let layout = createLayout(newId);
    const first = layout.activeTabId;
    layout = addTab(layout, createTab(newId));
    const second = layout.activeTabId;
    expect(cycleTab(layout, 1).activeTabId).toBe(first);
    layout = closeTab(layout, second, newId);
    expect(layout.activeTabId).toBe(first);
    layout = closeTab(layout, first, newId);
    expect(layout.tabs).toHaveLength(1);
    expect(layout.activeTabId).not.toBe(first);
  });
});

describe("minimized panes", () => {
  const rectOf = (tab: WorkspaceTab, paneId: string) =>
    paneRects(visibleRoot(tab)).find((rect) => rect.paneId === paneId);

  it("gives a minimized pane's space to its neighbour and takes it back at the old size", () => {
    const { tab, a, c } = grid();
    const before = paneRects(tab.root);
    const minimized = minimizePane(tab, c);
    expect(minimizedPanes(minimized).map((pane) => pane.id)).toEqual([c]);
    expect(rectOf(minimized, a)).toEqual({ paneId: a, x: 0, y: 0, width: 0.5, height: 1 });
    expect(rectOf(minimized, c)).toBeUndefined();
    const restored = focusPane(minimized, c);
    expect(minimizedPanes(restored)).toEqual([]);
    expect(restored.focusedPaneId).toBe(c);
    expect(paneRects(visibleRoot(restored))).toEqual(before);
  });

  it("moves focus off a minimized pane and keeps one pane on screen", () => {
    const newId = ids();
    let tab = createTab(newId, thread("a"));
    const [a] = paneIds(tab);
    tab = splitPane(tab, a!, "row", newId);
    const b = tab.focusedPaneId;
    tab = minimizePane(tab, b);
    expect(tab.focusedPaneId).toBe(a);
    expect(minimizePane(tab, a!)).toBe(tab);
  });

  it("keeps panes minimized through splits and drops them when closed", () => {
    let { tab, a, b, c, newId } = grid();
    tab = minimizePane(tab, c);
    tab = splitPane(tab, b, "row", newId);
    expect(minimizedPanes(tab).map((pane) => pane.id)).toEqual([c]);
    tab = closePane(tab, c)!;
    expect(minimizedPanes(tab)).toEqual([]);
    expect(rectOf(tab, a)?.height).toBe(1);
  });

  it("restores a minimized pane when the route opens its thread", () => {
    const newId = ids();
    let tab = createTab(newId, thread("a"));
    const [a] = paneIds(tab);
    tab = splitPane(tab, a!, "row", newId);
    tab = minimizePane(tab, a!);
    const layout = applyRouteTarget({ tabs: [tab], activeTabId: tab.id }, thread("a"), newId);
    expect(activeTab(layout).focusedPaneId).toBe(a);
    expect(minimizedPanes(activeTab(layout))).toEqual([]);
  });
});

describe("pinned panes", () => {
  const targetOf = (layout: WorkspaceLayout, paneId: string) =>
    listPanes(activeTab(layout).root).find((pane) => pane.id === paneId)?.target;

  it("opens a navigation in another pane, an empty one first, while a pinned pane has focus", () => {
    let { tab, a, newId } = grid();
    tab = togglePanePin(focusPane(tab, a), a);
    const layout = applyRouteTarget({ tabs: [tab], activeTabId: tab.id }, thread("x"), newId);
    expect(targetOf(layout, a)).toEqual(thread("a"));
    const host = activeTab(layout).focusedPaneId;
    expect(host).not.toBe(a);
    expect(targetOf(layout, host)).toEqual(thread("x"));
  });

  it("splits beside a lone pinned pane, and opens a tab when the pinned tab is full", () => {
    const newId = ids();
    let tab = createTab(newId, thread("a"));
    const [a] = paneIds(tab);
    tab = togglePanePin(tab, a!);
    let layout = applyRouteTarget({ tabs: [tab], activeTabId: tab.id }, thread("x"), newId);
    expect(paneIds(activeTab(layout))).toHaveLength(2);
    expect(targetOf(layout, a!)).toEqual(thread("a"));
    expect(targetOf(layout, activeTab(layout).focusedPaneId)).toEqual(thread("x"));

    let full = createTab(newId, thread("a"));
    const [first] = paneIds(full);
    while (paneIds(full).length < MAX_PANES_PER_TAB) {
      full = splitPane(full, full.focusedPaneId, "row", newId);
    }
    for (const paneId of paneIds(full)) full = togglePanePin(full, paneId);
    full = focusPane(full, first!);
    layout = applyRouteTarget({ tabs: [full], activeTabId: full.id }, thread("x"), newId);
    expect(layout.tabs).toHaveLength(2);
    expect(targetOf(layout, activeTab(layout).focusedPaneId)).toEqual(thread("x"));
  });

  it("keeps the pin through layout changes, drops it with the pane, and unpins", () => {
    let { tab, a, b, newId } = grid();
    tab = togglePanePin(tab, b);
    tab = splitPane(tab, a, "row", newId);
    expect(isPanePinned(tab, b)).toBe(true);
    expect(isPanePinned(togglePanePin(tab, b), b)).toBe(false);
    tab = closePane(tab, b)!;
    expect(tab.pinnedPaneIds).toBeUndefined();
  });
});
