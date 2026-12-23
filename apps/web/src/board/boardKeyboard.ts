import { registerCommands } from "../shortcuts/dispatcher";
import { isBoardWindow } from "../workspace/workspaceWindows";
import { useBoardStore } from "./boardStore";

const CARD = "[data-board-card]";

function moveFocus(root: HTMLElement, key: string): boolean {
  const columns = Array.from(root.querySelectorAll("[data-board-column]"), (column) =>
    Array.from(column.querySelectorAll<HTMLElement>(CARD)),
  ).filter((cards) => cards.length > 0);
  const current = document.activeElement?.closest("[data-board-item]")?.querySelector(CARD);
  const x = columns.findIndex((cards) => cards.some((card) => card === current));
  const y = columns[x]?.findIndex((card) => card === current) ?? -1;
  const column =
    x === -1 ? columns[0] : columns[key === "ArrowLeft" ? x - 1 : key === "ArrowRight" ? x + 1 : x];
  if (!column) return false;
  const index = key === "ArrowUp" ? y - 1 : key === "ArrowDown" ? y + 1 : y;
  const card = column[Math.min(Math.max(index, 0), column.length - 1)]!;
  card.focus({ preventScroll: true });
  card.closest("[data-board-item]")?.scrollIntoView({ block: "nearest" });
  return true;
}

/** Ref callback for the board: takes focus, moves it with the arrows, and closes on Escape. */
export function attachBoardKeyboard(root: HTMLElement | null) {
  if (!root) return undefined;
  const previous = document.activeElement;
  (root.querySelector<HTMLElement>(CARD) ?? root).focus({ preventScroll: true });
  return registerCommands(
    {},
    {
      onKeyDown: (event) => {
        const { target } = event;
        if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
          return false;
        }
        // A popup or dialog over the board holds focus outside it and handles its own keys.
        if (!(target instanceof Element) || (target !== document.body && !root.contains(target))) {
          return false;
        }
        if (useBoardStore.getState().dragging) return false;
        if (event.key === "Escape") {
          if (isBoardWindow) return false;
          event.preventDefault();
          useBoardStore.getState().setOpen(false);
          requestAnimationFrame(() => {
            if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
          });
          return true;
        }
        if (!event.key.startsWith("Arrow")) return false;
        if (target.closest("input, textarea, [role='combobox'], [data-approval-detail]")) {
          return false;
        }
        const outsideCards = target === document.body || target === root;
        if (!outsideCards && !target.closest("[data-board-item]")) return false;
        if (!moveFocus(root, event.key)) return false;
        event.preventDefault();
        return true;
      },
    },
  );
}
