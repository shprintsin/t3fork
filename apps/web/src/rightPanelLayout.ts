import { createContext } from "react";

export const RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY = "(max-width: 980px)";
export const RIGHT_PANEL_INLINE_LAYOUT_MAX_WIDTH = 980;

/** True inside a split pane too narrow for an inline right panel, whatever the window's width. */
export const NarrowPaneContext = createContext(false);

export type ThreadPanelPresentation = "inline" | "popover";
