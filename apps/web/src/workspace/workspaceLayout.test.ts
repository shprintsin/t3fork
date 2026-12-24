import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadRouteTarget } from "../threadRoutes";
import { deleteWorkspace, switchedTo, useSavedWorkspaces, withWorkspace } from "./savedWorkspaces";
import {
  activeTab,
  addTab,
  adjacentPane,
  adoptThread,
  applyRouteTarget,
  closedPane,
  closedScreen,
  closePane,
  closeTab,
  createLayout,
  compactScreen,
  createTab,
  cycleTab,
  dropPane,
  dropThread,
  dropThreadWindow,
  focusPane,
  focusWindow,
  listPanes,
  MAX_PANES_PER_TAB,
  minimizedPanes,
  minimizePane,
  moveToScreen,
  openWindow,
  openWindows,
  paneRects,
  reopenClosed,
  resizeFocusedPane,
  resizeSplit,
  splitPane,
  swapPanes,
  swapWindows,
  dropWindow,
  isPanePinned,
  togglePanePin,
  toggleZoom,
  uniqueWindows,
  unshareSplit,
  updateActiveTab,
  visibleRoot,
  WINDOWS_PER_SCREEN,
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
  it("fills an empty focused window, then grows the screen to a 2x2 grid", () => {
    const newId = ids();
    let layout = createLayout(newId);
    layout = adoptThread(layout, thread("x"), newId);
    expect(listPanes(activeTab(layout).root).map((pane) => pane.target)).toEqual([thread("x")]);
    for (const id of ["y", "z", "w"]) layout = adoptThread(layout, thread(id), newId);
    const tab = activeTab(layout);
    expect(listPanes(tab.root).map((pane) => pane.target)).toEqual(
      ["x", "z", "y", "w"].map(thread),
    );
    expect(paneRects(tab.root).map(({ x, y, width, height }) => [x, y, width, height])).toEqual([
      [0, 0, 0.5, 0.5],
      [0, 0.5, 0.5, 0.5],
      [0.5, 0, 0.5, 0.5],
      [0.5, 0.5, 0.5, 0.5],
    ]);
    expect(listPanes(tab.root).find((pane) => pane.id === tab.focusedPaneId)?.target).toEqual(
      thread("w"),
    );
  });

  it("opens a new screen at the end when the last one is full", () => {
    const newId = ids();
    let layout = createLayout(newId);
    for (let index = 0; index < WINDOWS_PER_SCREEN; index++) {
      layout = adoptThread(layout, thread(`t${index}`), newId);
    }
    const full = activeTab(layout);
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

describe("windows", () => {
  it("gives a closed window's space to the others, and closes a screen left with none", () => {
    const newId = ids();
    let layout = openWindow(createLayout(newId), thread("a"), newId);
    layout = openWindow(layout, thread("b"), newId);
    const [a, b] = paneIds(activeTab(layout));
    const closed = closePane(activeTab(layout), b!)!;
    expect(paneRects(closed.root)).toEqual([{ paneId: a, x: 0, y: 0, width: 1, height: 1 }]);
    expect(closed.focusedPaneId).toBe(a);
    expect(closePane(closed, a!)).toBeNull();
  });

  it("drops the empty windows of a saved screen", () => {
    const newId = ids();
    let tab = createTab(newId, thread("a"));
    tab = splitPane(tab, paneIds(tab)[0]!, "row", newId);
    expect(listPanes(compactScreen(tab).root).map((pane) => pane.target)).toEqual([thread("a")]);
  });

  it("trades windows across screens and focuses one on its own screen", () => {
    const newId = ids();
    const first = createTab(newId, thread("a"));
    const second = createTab(newId, thread("b"));
    const [a] = paneIds(first);
    const [b] = paneIds(second);
    let layout: WorkspaceLayout = { tabs: [first, second], activeTabId: first.id };
    const moved = dropWindow(layout, a!, b!, "left", newId);
    expect(moved.tabs[0]!.id).toBe(first.id);
    expect(listPanes(moved.tabs[0]!.root)[0]!.target).toBeNull();
    expect(paneIds(moved.tabs[1]!)).toEqual([a, b]);
    const minimized = minimizePane(moved.tabs[1]!, a!);
    const restored = dropWindow(
      { ...moved, tabs: [moved.tabs[0]!, minimized] },
      a!,
      moved.tabs[0]!.focusedPaneId,
      "center",
      newId,
    );
    expect(paneIds(restored.tabs[0]!)).toEqual([a]);
    expect(minimizedPanes(restored.tabs[1]!)).toEqual([]);
    layout = swapWindows(layout, a!, b!);
    expect(paneIds(layout.tabs[0]!)[0]).toBe(b);
    expect(layout.tabs[0]!.focusedPaneId).toBe(b);
    expect(focusWindow(layout, a!).activeTabId).toBe(second.id);
  });
});

describe("moving a window to a screen", () => {
  it("joins a screen or gets a new last one, and drops the screen it leaves empty", () => {
    const { tab: full, newId } = grid();
    let split = createTab(newId, thread("x"));
    const [x] = paneIds(split);
    split = togglePanePin(dropThread(split, thread("y"), x!, "right", newId), x!);
    const other = { ...full, id: "full" };
    const start: WorkspaceLayout = { tabs: [split, other], activeTabId: split.id };

    const joined = moveToScreen(start, x!, other.id, newId);
    expect(joined.activeTabId).toBe(other.id);
    expect(activeTab(joined).focusedPaneId).toBe(x);
    expect(isPanePinned(activeTab(joined), x!)).toBe(true);
    expect(paneIds(joined.tabs[0]!)).toHaveLength(1);

    const alone = moveToScreen(start, x!, null, newId);
    expect(alone.tabs).toHaveLength(3);
    expect(paneIds(activeTab(alone))).toEqual([x]);
    expect(moveToScreen(alone, x!, null, newId)).toBe(alone);
    const back = moveToScreen(alone, x!, split.id, newId);
    expect(back.tabs.map((tab) => tab.id)).toEqual([split.id, other.id]);
    expect(paneIds(activeTab(back))).toContain(x);
  });
});

describe("one window per thread", () => {
  const threads = (layout: WorkspaceLayout) =>
    layout.tabs.map((tab) => listPanes(tab.root).map((pane) => pane.target));

  it("moves a dropped thread's window from another screen, and drops a screen left empty", () => {
    const { tab, a, newId } = grid();
    for (const zone of ["right", "center"] as const) {
      const other = createTab(newId, thread("x"));
      const layout = dropThreadWindow(
        { tabs: [tab, other], activeTabId: tab.id },
        thread("x"),
        a,
        zone,
        newId,
      );
      expect(threads(layout).flat().filter(Boolean)).toHaveLength(2);
      expect(activeTab(layout).id).toBe(tab.id);
      expect(activeTab(layout).focusedPaneId).toBe(other.focusedPaneId);
      expect(layout.tabs).toHaveLength(zone === "center" ? 2 : 1);
    }
  });

  it("keeps the window in view of a thread saved twice", () => {
    const newId = ids();
    const twice = createTab(newId, thread("x"));
    let shown = splitPane(createTab(newId, thread("a")), "id-3", "row", newId);
    shown = dropThread(shown, thread("x"), shown.focusedPaneId, "center", newId);
    const tabs = [twice, shown];
    expect(threads(uniqueWindows({ tabs, activeTabId: shown.id }))).toEqual([
      [thread("a"), thread("x")],
    ]);
    const hidden = minimizePane(shown, shown.focusedPaneId);
    expect(threads(uniqueWindows({ tabs: [twice, hidden], activeTabId: hidden.id }))).toEqual([
      [thread("x")],
      [thread("a")],
    ]);
  });

  it("tells windows in view from minimized ones and those of other screens", () => {
    const newId = ids();
    let tab = createTab(newId, thread("a"));
    tab = dropThread(tab, thread("b"), tab.focusedPaneId, "right", newId);
    tab = minimizePane(tab, tab.focusedPaneId);
    const other = createTab(newId, thread("c"));
    const shown = openWindows({ tabs: [tab, other], activeTabId: tab.id });
    expect(shown.map((window) => window.visible)).toEqual([true, false, false]);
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

  it("keeps a window's thread and opens the navigation in a new window beside it", () => {
    const newId = ids();
    const screen = createTab(newId, thread("a"));
    const [a] = paneIds(screen);
    const layout = applyRouteTarget({ tabs: [screen], activeTabId: screen.id }, thread("x"), newId);
    const next = activeTab(layout).focusedPaneId;
    expect(paneIds(activeTab(layout))).toEqual([a, next]);
    expect(targetOf(layout, a!)).toEqual(thread("a"));
    expect(targetOf(layout, next)).toEqual(thread("x"));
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

describe("reopening closed windows", () => {
  /** The grid with a thread in every window and the top right one pinned, on its own screen. */
  function filled() {
    const { tab, a, b, c, d, newId } = grid();
    let screen = tab;
    for (const [id, name] of [
      [b, "b"],
      [c, "c"],
      [d, "d"],
    ] as const) {
      screen = dropThread(screen, thread(name), id, "center", newId);
    }
    const layout: WorkspaceLayout = {
      tabs: [togglePanePin(focusPane(screen, b), b)],
      activeTabId: screen.id,
    };
    return { layout, a, b, c, d, newId };
  }
  const close = (layout: WorkspaceLayout, paneId: string, newId: () => string) =>
    updateActiveTab(layout, (tab) => closePane(tab, paneId), newId);

  it("puts windows back in their places, last closed first, with size, color and pin", () => {
    const { layout, b, d, newId } = filled();
    const before = paneRects(activeTab(layout).root);
    const closedB = closedPane(layout, b)!;
    const withoutB = close(layout, b, newId);
    const closedD = closedPane(withoutB, d)!;
    const withoutBoth = close(withoutB, d, newId);
    const restored = reopenClosed(reopenClosed(withoutBoth, closedD, newId), closedB, newId);
    const tab = activeTab(restored);
    expect(paneRects(tab.root)).toEqual(before);
    expect(listPanes(tab.root)).toEqual(listPanes(activeTab(layout).root));
    expect(tab.focusedPaneId).toBe(b);
    expect(isPanePinned(tab, b)).toBe(true);
  });

  it("joins the active screen when its old screen is gone, or gets its own when that is full", () => {
    const { layout, b, newId } = filled();
    const closed = closedPane(layout, b)!;
    const elsewhere = createTab(newId, thread("x"));
    const joined = reopenClosed({ tabs: [elsewhere], activeTabId: elsewhere.id }, closed, newId);
    expect(joined.tabs).toHaveLength(1);
    expect(paneIds(joined.tabs[0]!)).toEqual([...paneIds(elsewhere), b]);

    const full = createTab(newId, thread("w"));
    const crowded = ["x", "y", "z"].reduce(
      (current, name) => openWindow(current, thread(name), newId),
      { tabs: [full], activeTabId: full.id } as WorkspaceLayout,
    );
    const own = reopenClosed(crowded, closed, newId);
    expect(own.tabs).toHaveLength(2);
    expect(paneIds(activeTab(own))).toEqual([b]);
    expect(isPanePinned(activeTab(own), b)).toBe(true);
  });

  it("focuses a thread that is open again instead of showing it twice", () => {
    const { layout, b, newId } = filled();
    const closed = closedPane(layout, b)!;
    const opened = openWindow(close(layout, b, newId), thread("b"), newId);
    const elsewhere = updateActiveTab(opened, (tab) => focusPane(tab, paneIds(tab)[0]!), newId);
    const next = reopenClosed(elsewhere, closed, newId);
    expect(paneIds(activeTab(next))).toEqual(paneIds(activeTab(opened)));
    expect(activeTab(next).focusedPaneId).toBe(activeTab(opened).focusedPaneId);
  });

  it("brings a screen back at its place without the windows that are open elsewhere", () => {
    const { layout, a, b, c, d, newId } = filled();
    const other = createTab(newId, thread("x"));
    const two: WorkspaceLayout = {
      tabs: [layout.tabs[0]!, other],
      activeTabId: layout.activeTabId,
    };
    const closed = closedScreen(two, layout.activeTabId)!;
    const reopened = openWindow(closeTab(two, layout.activeTabId, newId), thread("a"), newId);
    const next = reopenClosed(reopened, closed, newId);
    expect(next.tabs.map((tab) => tab.id)).toEqual([layout.activeTabId, other.id]);
    expect(paneIds(next.tabs[0]!)).toEqual([c, b, d]);
    expect(paneIds(next.tabs[0]!)).not.toContain(a);
  });
});

describe("saved workspaces", () => {
  const none = { workspaces: [], currentId: null };

  it("saves the screens it leaves and brings them back unchanged", () => {
    const { tab, a, newId } = grid();
    const shown: WorkspaceLayout = { tabs: [compactScreen(tab)], activeTabId: tab.id };
    const named = withWorkspace(none, shown, "Doctorate", "empty", newId);
    expect(named.layout).toBe(shown);
    const press = withWorkspace(named.saved, shown, "Press", "empty", newId);
    expect(listPanes(activeTab(press.layout).root).map((pane) => pane.target)).toEqual([null]);

    const edited = openWindow(press.layout, thread("p"), newId);
    const doctorate = switchedTo(press.saved, edited, named.saved.currentId!, newId)!;
    expect(doctorate.layout).toEqual(shown);
    expect(paneIds(doctorate.layout.tabs[0]!)).toEqual([a]);
    const back = switchedTo(doctorate.saved, doctorate.layout, press.saved.currentId!, newId)!;
    expect(back.layout).toEqual(edited);
    expect(switchedTo(back.saved, back.layout, press.saved.currentId!, newId)).toBeNull();
  });

  it("copies screens under new ids", () => {
    const { tab, b, newId } = grid();
    const shown: WorkspaceLayout = { tabs: [togglePanePin(tab, b)], activeTabId: tab.id };
    const named = withWorkspace(none, shown, "One", "copy", newId);
    const { layout } = withWorkspace(named.saved, shown, "Two", "copy", newId);
    const copied = activeTab(layout);
    const all = new Set([tab.id, ...paneIds(tab), copied.id, ...paneIds(copied)]);
    expect(all.size).toBe(10);
    expect(paneRects(copied.root).map(({ paneId: _, ...rect }) => rect)).toEqual(
      paneRects(tab.root).map(({ paneId: _, ...rect }) => rect),
    );
    expect(copied.pinnedPaneIds).toEqual([paneIds(copied)[paneIds(tab).indexOf(b)]]);
    expect(paneIds(copied)).toContain(copied.focusedPaneId);
  });

  it("keeps screens whose workspace was deleted when another workspace opens", () => {
    const newId = ids();
    const first = openWindow(createLayout(newId), thread("a"), newId);
    const one = withWorkspace(none, first, "One", "empty", newId);
    const two = withWorkspace(one.saved, first, "Two", "empty", newId);
    const shown = openWindow(two.layout, thread("b"), newId);
    useSavedWorkspaces.setState(two.saved);
    deleteWorkspace(two.saved.currentId!);
    const left = useSavedWorkspaces.getState();
    expect(left.currentId).toBeNull();
    const { saved } = switchedTo(left, shown, one.saved.currentId!, newId)!;
    expect(saved.workspaces.map(({ name, layout }) => [name, layout])).toEqual([
      ["One", first],
      ["", shown],
    ]);
  });
});
