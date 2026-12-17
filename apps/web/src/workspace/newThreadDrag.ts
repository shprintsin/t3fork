import type { PointerEvent as ReactPointerEvent } from "react";

import { paneDropAt, setPaneDropHint } from "./paneDrop";
import { useWorkspaceLayoutStore } from "./workspaceLayoutStore";

const DRAG_DISTANCE = 6;

/**
 * Lets a "new thread" button be dragged onto the windows: dropped on one, the new thread opens
 * beside its edge or in its place. A press that never moves stays a click and opens it as usual.
 */
export function startNewThreadDrag(
  event: ReactPointerEvent<HTMLElement>,
  openNewThread: () => void,
) {
  if (event.button !== 0 || event.pointerType === "touch") return;
  const origin = { x: event.clientX, y: event.clientY };
  let dragging = false;
  const onMove = (move: PointerEvent) => {
    const point = { x: move.clientX, y: move.clientY };
    if (!dragging) {
      if (Math.hypot(point.x - origin.x, point.y - origin.y) < DRAG_DISTANCE) return;
      dragging = true;
      document.documentElement.dataset.newThreadDrag = "";
    }
    move.preventDefault();
    setPaneDropHint(paneDropAt(point));
  };
  const finish = (end: PointerEvent) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    if (!dragging) return;
    delete document.documentElement.dataset.newThreadDrag;
    setPaneDropHint(null);
    // The release must not also click whatever it ended on, the button included.
    const swallow = (click: MouseEvent) => {
      click.preventDefault();
      click.stopPropagation();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    const drop = end.type === "pointerup" ? paneDropAt({ x: end.clientX, y: end.clientY }) : null;
    if (drop === null) return;
    useWorkspaceLayoutStore.getState().emptyPaneAt(drop.paneId, drop.zone);
    openNewThread();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
}
