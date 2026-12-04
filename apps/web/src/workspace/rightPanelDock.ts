import { createContext } from "react";
import { create } from "zustand";

/**
 * In a split tab the right panel docks at the window's edge instead of inside its pane. One pane
 * owns the dock: the focused pane when its panel is open, else the last owner that is still open.
 */
export interface RightPanelDock {
  readonly paneId: string;
  readonly focused: boolean;
  /** Where the owner's panel renders; null until it mounts. */
  readonly slot: HTMLElement | null;
  /** The row the dock shares with the panes; it bounds the panel's width. */
  readonly row: HTMLElement | null;
}

export const RightPanelDockContext = createContext<RightPanelDock | null>(null);

interface RightPanelDockState {
  readonly owner: string | null;
  readonly open: readonly string[];
  report: (paneId: string, open: boolean, focused: boolean) => void;
  release: (paneId: string) => void;
}

export const useRightPanelDockStore = create<RightPanelDockState>()((set) => ({
  owner: null,
  open: [],
  report: (paneId, open, focused) =>
    set((state) => {
      if (!open) return withoutPane(state, paneId);
      const openIds = state.open.includes(paneId) ? state.open : [...state.open, paneId];
      const owner = focused || state.owner === null ? paneId : state.owner;
      return owner === state.owner && openIds === state.open ? state : { owner, open: openIds };
    }),
  release: (paneId) => set((state) => withoutPane(state, paneId)),
}));

function withoutPane(state: RightPanelDockState, paneId: string) {
  if (!state.open.includes(paneId) && state.owner !== paneId) return state;
  const open = state.open.filter((id) => id !== paneId);
  return { open, owner: state.owner === paneId ? (open.at(-1) ?? null) : state.owner };
}
