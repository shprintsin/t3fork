import { useSyncExternalStore } from "react";

import type { PaneDropZone } from "./workspaceLayout";

export interface PaneDropHint {
  readonly paneId: string;
  readonly zone: PaneDropZone;
}

/** Share of a pane's width or height, from each edge, that snaps beside it rather than into it. */
const EDGE_ZONE = 0.3;

let hint: PaneDropHint | null = null;
const listeners = new Set<() => void>();

export function setPaneDropHint(next: PaneDropHint | null) {
  if (hint?.paneId === next?.paneId && hint?.zone === next?.zone) return;
  hint = next;
  for (const listener of listeners) listener();
}

export function usePaneDropHint(): PaneDropHint | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => hint,
    () => null,
  );
}

/** The visible pane under a point, and whether the point is near one of its edges. */
export function paneDropAt(
  point: { x: number; y: number },
  draggedPaneId?: string,
): PaneDropHint | null {
  const pane = document
    .elementsFromPoint(point.x, point.y)
    .find(
      (element): element is HTMLElement =>
        element instanceof HTMLElement && element.dataset.workspacePane !== undefined,
    );
  const paneId = pane?.dataset.workspacePane;
  if (!pane || !paneId || paneId === draggedPaneId) return null;
  return paneDropZone(pane, paneId, point);
}

export function paneDropZone(
  pane: Element,
  paneId: string,
  point: { x: number; y: number },
): PaneDropHint {
  const rect = pane.getBoundingClientRect();
  const x = (point.x - rect.left) / rect.width;
  const y = (point.y - rect.top) / rect.height;
  const edges = [
    ["left", x],
    ["right", 1 - x],
    ["up", y],
    ["down", 1 - y],
  ] as const;
  const [side, distance] = edges.reduce((nearest, edge) => (edge[1] < nearest[1] ? edge : nearest));
  return { paneId, zone: distance < EDGE_ZONE ? side : "center" };
}
