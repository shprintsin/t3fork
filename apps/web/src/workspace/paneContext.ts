import { createContext } from "react";

/** True inside a split pane, which trades the single-thread layout for density. */
export const SplitPaneContext = createContext(false);
