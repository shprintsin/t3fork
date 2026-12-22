import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { PointerEvent as ReactPointerEvent } from "react";

import {
  dropThreadContext,
  endThreadContextDrag,
  moveThreadContextDrag,
} from "../components/chat/threadContextDrag";
import { isBoardWindow } from "../workspace/workspaceWindows";
import { useBoardStore } from "./boardStore";

const DRAG_DISTANCE = 6;

/**
 * Drags a card onto the windows under the board, which steps aside meanwhile. The drop is the
 * sidebar's: beside a window's edge or in its place, or into a prompt as context.
 */
export function startBoardCardDrag(
  event: ReactPointerEvent<HTMLElement>,
  shell: Pick<EnvironmentThreadShell, "environmentId" | "id" | "title">,
) {
  if (event.button !== 0 || event.pointerType === "touch" || isBoardWindow) return;
  if (event.target instanceof Element && event.target.closest("[data-board-actions]")) return;
  const origin = { x: event.clientX, y: event.clientY };
  let dragging = false;
  const onMove = (move: PointerEvent) => {
    const point = { x: move.clientX, y: move.clientY };
    if (!dragging) {
      if (Math.hypot(point.x - origin.x, point.y - origin.y) < DRAG_DISTANCE) return;
      dragging = true;
      useBoardStore.setState({ dragging: true });
    }
    move.preventDefault();
    moveThreadContextDrag(point, { title: shell.title, count: 1 });
  };
  const finish = (end: PointerEvent) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    if (!dragging) return;
    // The release must not also click whatever it ended on, the card included.
    const swallow = (click: MouseEvent) => {
      click.preventDefault();
      click.stopPropagation();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    const dropped =
      end.type === "pointerup" &&
      dropThreadContext({ x: end.clientX, y: end.clientY }, [
        { environmentId: shell.environmentId, threadId: shell.id, title: shell.title },
      ]);
    endThreadContextDrag();
    useBoardStore.setState({ dragging: false });
    if (dropped) useBoardStore.getState().setOpen(false);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
}
