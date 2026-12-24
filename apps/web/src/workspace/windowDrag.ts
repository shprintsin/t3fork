import type { DragEvent, PointerEvent } from "react";
import { create } from "zustand";

import { paneDropZone, setPaneDropHint } from "./paneDrop";
import { popOutPane } from "./paneWindowActions";
import { useWorkspaceLayoutStore } from "./workspaceLayoutStore";

const WINDOW_DRAG_TYPE = "application/x-t3-workspace-window";

/** The window being dragged from this app window, and whether some window is dragged over it. */
export const useWindowDrag = create<{ paneId: string | null; over: boolean }>(() => ({
  paneId: null,
  over: false,
}));

export function isWindowDrag(event: DragEvent | globalThis.DragEvent): boolean {
  return event.dataTransfer?.types.includes(WINDOW_DRAG_TYPE) ?? false;
}

export function draggedWindow(event: DragEvent): string {
  return event.dataTransfer.getData(WINDOW_DRAG_TYPE);
}

export function startWindowDrag(event: DragEvent, paneId: string) {
  event.dataTransfer.setData(WINDOW_DRAG_TYPE, paneId);
  event.dataTransfer.effectAllowed = "move";
  // Chromium drops a drag whose source changes while it starts.
  setTimeout(() => useWindowDrag.setState({ paneId }), 0);
}

/** Follows window drags over this app window, one from another app window included. */
export function watchWindowDrags(): () => void {
  const onOver = (event: globalThis.DragEvent) => {
    if (isWindowDrag(event) && !useWindowDrag.getState().over) {
      useWindowDrag.setState({ over: true });
    }
  };
  const onLeave = (event: globalThis.DragEvent) => {
    if (event.relatedTarget === null && useWindowDrag.getState().over) {
      useWindowDrag.setState({ over: false });
    }
  };
  const end = () => {
    const { paneId, over } = useWindowDrag.getState();
    if (paneId === null && !over) return;
    useWindowDrag.setState({ paneId: null, over: false });
    setPaneDropHint(null);
  };
  // After the drop's own handlers, whose targets go away with the drag.
  const endLater = () => setTimeout(end, 0);
  window.addEventListener("dragover", onOver, true);
  window.addEventListener("dragleave", onLeave, true);
  window.addEventListener("drop", endLater, true);
  window.addEventListener("dragend", endLater, true);
  // A source whose screen left the page sends no dragend; the pointer only moves once it is over.
  window.addEventListener("pointermove", end, true);
  return () => {
    window.removeEventListener("dragover", onOver, true);
    window.removeEventListener("dragleave", onLeave, true);
    window.removeEventListener("drop", endLater, true);
    window.removeEventListener("dragend", endLater, true);
    window.removeEventListener("pointermove", end, true);
  };
}

export function windowDropHandlers(paneId: string) {
  const zone = (event: DragEvent) =>
    paneDropZone(event.currentTarget, paneId, { x: event.clientX, y: event.clientY });
  return {
    onDragOverCapture(event: DragEvent) {
      if (!isWindowDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      setPaneDropHint(zone(event));
    },
    onDragLeaveCapture(event: DragEvent) {
      if (
        isWindowDrag(event) &&
        !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))
      )
        setPaneDropHint(null);
    },
    onDropCapture(event: DragEvent) {
      const source = draggedWindow(event);
      if (!source) return;
      event.preventDefault();
      event.stopPropagation();
      setPaneDropHint(null);
      useWorkspaceLayoutStore.getState().dropPane(source, paneId, zone(event).zone);
    },
  };
}

/** The whole header drags, title included; a press that never moves stays a click. */
export function startsHeaderDrag(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    target.closest("[data-chat-header]") !== null &&
    target.closest(
      "[data-workspace-titlebar-controls], [data-pane-actions], input, textarea, [contenteditable]",
    ) === null
  );
}

const startedOnHeader = (event: DragEvent) =>
  event.target instanceof HTMLElement && event.target.matches("[data-chat-header]");

/** Drags a window by its header; let go outside the app window, it opens in one of its own. */
export function windowDragSource(paneId: string) {
  return {
    onPointerDown(event: PointerEvent) {
      if (!(event.target instanceof Element)) return;
      const header = event.target.closest<HTMLElement>("[data-chat-header]");
      if (header) header.draggable = startsHeaderDrag(event.target);
    },
    onDragStart(event: DragEvent) {
      if (startedOnHeader(event)) startWindowDrag(event, paneId);
    },
    onDragEnd(event: DragEvent) {
      if (
        startedOnHeader(event) &&
        event.dataTransfer.dropEffect === "none" &&
        (event.clientX < 0 ||
          event.clientY < 0 ||
          event.clientX >= window.innerWidth ||
          event.clientY >= window.innerHeight)
      ) {
        void popOutPane(paneId, { x: event.screenX, y: event.screenY });
      }
    },
  };
}
