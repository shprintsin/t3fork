import type { AnyRouter } from "@tanstack/react-router";
import { PANE_FOCUS_KEYBINDING_COMMANDS } from "@t3tools/contracts/keybindings";

import { useBoardStore } from "../board/boardStore";
import { isCommandPaletteOpen } from "../commandPaletteBus";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { type CommandHandler, registerCommands } from "../shortcuts/dispatcher";
import { movePaneToMainWindow, popOutPane } from "./paneWindowActions";
import { useFocusMode } from "./focusMode";
import { openSavedWorkspacesMenu } from "./SavedWorkspacesMenu";
import { installTabSwipe } from "./tabSwipe";
import {
  activeTab,
  listPanes,
  visibleRoot,
  type PaneDirection,
  type SplitDirection,
} from "./workspaceLayout";
import { useNotesStore } from "../notes/notesStore";
import { useSingleWindow, useWorkspaceLayoutStore } from "./workspaceLayoutStore";
import { isBoardWindow } from "./workspaceWindows";

const CHAT_ROUTE_ID = "/_chat";

/** Puts the caret at the end of the focused pane's prompt, from anywhere in the window. */
function focusComposer(paneId: string) {
  const pane = document.querySelector(`[data-workspace-pane="${CSS.escape(paneId)}"]`) ?? document;
  const editor = pane.querySelector<HTMLElement>(
    '[data-chat-composer-form] [contenteditable="true"]',
  );
  if (!editor) return;
  editor.focus();
  const selection = window.getSelection();
  selection?.selectAllChildren(editor);
  selection?.collapseToEnd();
}

export function installWorkspaceCommands(router: AnyRouter): () => void {
  const store = useWorkspaceLayoutStore.getState;
  const run =
    (action: () => void): CommandHandler =>
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      action();
    };
  const split = (direction: SplitDirection) => run(() => store().splitFocusedPane(direction));
  const focus = (direction: PaneDirection) => run(() => store().focusAdjacentPane(direction));
  const resize = (direction: PaneDirection) => run(() => store().resizeFocusedPane(direction));
  const focusNumbered = Object.fromEntries(
    PANE_FOCUS_KEYBINDING_COMMANDS.map((command, index) => [
      command,
      run(() => {
        const pane = listPanes(visibleRoot(activeTab(store())))[index];
        if (pane) store().focusPane(pane.id);
      }),
    ]),
  );
  const when = () =>
    router.state.matches.some((match) => match.routeId === CHAT_ROUTE_ID) &&
    !router.state.matches.some((match) => isAppModalPage(match.pathname)) &&
    !isCommandPaletteOpen();
  const panesVisible = () =>
    !useSingleWindow.getState().enabled && !useBoardStore.getState().open && when();
  // Going to a session shows it, so the board that covers the windows closes.
  const closeBoard = () => {
    if (!isBoardWindow && useBoardStore.getState().open) useBoardStore.getState().setOpen(false);
  };
  const removeRouteWatch = router.subscribe("onResolved", ({ fromLocation, pathChanged }) => {
    if (fromLocation && pathChanged) closeBoard();
  });
  // A sidebar click on the session the route already names is no navigation.
  const onClick = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest("[data-sidebar-row]")) closeBoard();
  };
  document.addEventListener("click", onClick);
  const removeSwipe = installTabSwipe(
    (step) => {
      if (!store().overview) store().stepScreen(step);
    },
    (zoomOut) => store().setOverview(zoomOut),
    panesVisible,
  );
  const removeCommands = registerCommands(
    {
      "pane.splitRight": split("row"),
      "pane.splitDown": split("column"),
      "pane.close": run(() => {
        const { tabs, activeTabId, closePane } = store();
        const tab = tabs.find((current) => current.id === activeTabId);
        if (tab) closePane(tab.focusedPaneId);
      }),
      "pane.zoom": run(() => store().toggleZoom()),
      "pane.minimize": run(() => {
        const { minimizePane } = store();
        minimizePane(activeTab(store()).focusedPaneId);
      }),
      "pane.togglePin": run(() => {
        const { togglePanePin } = store();
        togglePanePin(activeTab(store()).focusedPaneId);
      }),
      "pane.popOut": run(() => void popOutPane()),
      "pane.moveToMainWindow": run(() => void movePaneToMainWindow()),
      "pane.resizeLeft": resize("left"),
      "pane.resizeRight": resize("right"),
      "pane.resizeUp": resize("up"),
      "pane.resizeDown": resize("down"),
      "pane.focusLeft": focus("left"),
      "pane.focusRight": focus("right"),
      "pane.focusUp": focus("up"),
      "pane.focusDown": focus("down"),
      ...focusNumbered,
      "tab.new": run(() => store().newWindow()),
      "tab.next": run(() => store().stepScreen(1)),
      "tab.previous": run(() => store().stepScreen(-1)),
      "tab.overview": run(() => store().setOverview(!store().overview)),
    },
    { when: panesVisible },
  );
  const removeCommon = registerCommands(
    {
      "composer.focus": run(() => focusComposer(activeTab(store()).focusedPaneId)),
      "notes.toggle": run(() => useNotesStore.getState().toggle()),
      "board.toggle": run(() => useBoardStore.getState().toggle()),
      "workspace.focusMode": run(() => useFocusMode.getState().toggle()),
      "workspace.saved": run(openSavedWorkspacesMenu),
    },
    { when },
  );
  return () => {
    document.removeEventListener("click", onClick);
    removeRouteWatch();
    removeCommon();
    removeSwipe();
    removeCommands();
  };
}
