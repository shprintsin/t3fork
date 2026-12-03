import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadRouteTarget } from "../threadRoutes";
import {
  activeTab,
  addTab,
  adjacentPane,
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
  resizeSplit,
  splitPane,
  swapPanes,
  toggleZoom,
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
  it("splits up to the pane limit, focusing the new pane", () => {
    const { tab, newId } = grid();
    expect(listPanes(tab.root)).toHaveLength(MAX_PANES_PER_TAB);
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
    const { tab, b, newId } = grid();
    const dropped = dropThread(tab, thread("x"), b, "right", newId);
    expect(paneIds(dropped)).toEqual(paneIds(tab));
    expect(listPanes(dropped.root).find((pane) => pane.id === b)?.target).toEqual(thread("x"));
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
    const { tab, a, d } = grid();
    let layout: WorkspaceLayout = { tabs: [tab], activeTabId: tab.id };
    layout = applyRouteTarget(layout, thread("x"));
    const focused = listPanes(activeTab(layout).root).find((pane) => pane.id === d);
    expect(focused?.target).toEqual(thread("x"));
    layout = applyRouteTarget(layout, thread("a"));
    expect(activeTab(layout).focusedPaneId).toBe(a);
    expect(applyRouteTarget(layout, thread("a"))).toBe(layout);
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
