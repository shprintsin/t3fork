import { useEffect, useRef, useState, type ComponentProps } from "react";

import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import { NarrowPaneContext, RIGHT_PANEL_INLINE_LAYOUT_MAX_WIDTH } from "../rightPanelLayout";
import { useFocusMode } from "./focusMode";
import { SplitPaneContext } from "./paneContext";

/** Focus mode hides a chat's own header and the panel toggles that float over it. */
const FOCUS_MODE_CLASS =
  "[&_[data-chat-header]]:hidden! has-[[data-chat-header]]:[&_[data-workspace-titlebar-controls]]:hidden! [&_[data-chat-column]]:[--chat-header-height:0px]!";

/**
 * A box the chat fills as if it were the window. Titlebar controls are `fixed` to
 * `--workspace-controls-top/right`, which the root sets for the window; under the tab strip or in a
 * split pane they would land on the wrong pane, so this points them at its own corner.
 */
export function WorkspaceViewport({
  className,
  children,
  splitPane = false,
  style,
  ...props
}: ComponentProps<"div"> & { splitPane?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const focusMode = useFocusMode((state) => state.enabled);
  // A moved pane keeps its size, so the resize observer alone would miss it.
  const placement = `${style?.left} ${style?.top}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors this box's position and width into CSS variables and the narrow-pane flag
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      setNarrow(splitPane && rect.width <= RIGHT_PANEL_INLINE_LAYOUT_MAX_WIDTH);
      element.style.setProperty("--workspace-controls-top", `${rect.top}px`);
      element.style.setProperty(
        "--workspace-controls-right",
        `calc(${window.innerWidth - rect.right}px + 0.75rem + var(--pane-actions-width, 0px))`,
      );
    };
    update();
    const stop = observeResize(element, update);
    window.addEventListener("resize", update);
    return () => {
      stop();
      window.removeEventListener("resize", update);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- placement re-measures a pane that moved without resizing
  }, [splitPane, placement]);
  return (
    <div
      ref={ref}
      data-split-pane={splitPane || undefined}
      className={cn(
        "relative flex min-h-0 min-w-0 [--workspace-native-controls-inset:0px] *:data-[slot=sidebar-inset]:h-full!",
        focusMode && FOCUS_MODE_CLASS,
        className,
      )}
      style={style}
      {...props}
    >
      <SplitPaneContext value={splitPane}>
        <NarrowPaneContext value={narrow}>{children}</NarrowPaneContext>
      </SplitPaneContext>
    </div>
  );
}
