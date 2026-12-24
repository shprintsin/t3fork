import { useGT } from "gt-react";

import type { WindowMark as Mark } from "./openWindows";

/** A small window in its title color at a row's start: filled when in view, hollow when hidden. */
export function WindowMark({ mark }: { mark: Mark | null }) {
  if (mark === null) return null;
  return (
    <span
      aria-hidden
      data-window-mark={mark.visible ? "visible" : "hidden"}
      className="pointer-events-none absolute start-[3px] top-1/2 z-20 h-3.5 w-1 -translate-y-1/2 border"
      style={{ borderColor: mark.color, background: mark.visible ? mark.color : undefined }}
    />
  );
}

/** What the mark says, for the row's accessible description. */
export function useWindowMarkLabel(mark: Mark | null): string | undefined {
  const gt = useGT();
  if (mark === null) return undefined;
  return mark.visible ? gt`Shown in a window` : gt`Open in a hidden window`;
}
