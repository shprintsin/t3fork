import {
  ChevronLeftIcon,
  ChevronRightIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  AppWindowIcon,
  MonitorUpIcon,
  NotebookPenIcon,
  PlusIcon,
} from "lucide-react";
import { useGT } from "gt-react";

import { useBoardStore } from "../board/boardStore";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "../contextMenuSource";
import { readLocalApi } from "../localApi";
import { cn } from "../lib/utils";
import { NotesDrawer } from "../notes/NotesDrawer";
import { useNotesStore } from "../notes/notesStore";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";
import { moveScreenToOtherMonitor, screenDragHandlers } from "./paneWindowActions";
import {
  listPanes,
  paneColorValue,
  paneRects,
  visibleRoot,
  type WorkspaceTab,
} from "./workspaceLayout";
import { SavedWorkspacesMenu } from "./SavedWorkspacesMenu";
import { useSingleWindow, useWorkspaceLayoutStore } from "./workspaceLayoutStore";
import { isSecondaryWindow } from "./workspaceWindows";

const BAR_BUTTON_CLASS =
  "flex h-6 shrink-0 cursor-pointer items-center gap-1.5 px-1.5 text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent [-webkit-app-region:no-drag]";

/** A screen drawn small: the windows on it, minimized ones left out, in their title colors. */
function ScreenThumbnail({
  tab,
  index,
  active,
}: {
  tab: WorkspaceTab;
  index: number;
  active: boolean;
}) {
  const gt = useGT();
  const closeTab = useWorkspaceLayoutStore((state) => state.closeTab);
  const activateTab = useWorkspaceLayoutStore((state) => state.activateTab);
  const root = visibleRoot(tab);
  const panes = new Map(listPanes(root).map((pane) => [pane.id, pane]));
  const label = gt`Screen ${{ number: index + 1 }}`;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <button
          type="button"
          {...screenDragHandlers(tab.id)}
          aria-label={label}
          aria-current={active || undefined}
          className={cn(
            "relative h-4 w-6 shrink-0 cursor-grab border active:cursor-grabbing [-webkit-app-region:no-drag]",
            active ? "border-primary" : "border-border hover:border-muted-foreground",
          )}
          onClick={() => activateTab(tab.id)}
          onKeyDown={openContextMenuFromKeyboard}
          onContextMenu={async (event) => {
            event.preventDefault();
            event.stopPropagation();
            const action = await readLocalApi()?.contextMenu.show(
              [{ id: "close", label: gt`Close ${{ title: label }}` }],
              { x: event.clientX, y: event.clientY },
              contextMenuSourceOf(event),
            );
            if (action === "close") closeTab(tab.id);
          }}
        >
          {paneRects(root).map((rect) => {
            const pane = panes.get(rect.paneId);
            const color = pane?.target ? paneColorValue(pane.color) : null;
            return (
              <span
                key={rect.paneId}
                aria-hidden
                className="absolute border border-sidebar"
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.width * 100}%`,
                  height: `${rect.height * 100}%`,
                  background: color
                    ? `color-mix(in srgb, ${color} 70%, transparent)`
                    : "var(--color-muted)",
                }}
              />
            );
          })}
        </button>
      }
    />
  );
}

/** The bar above the screens: a map of them to jump to, a new window, and every window at once. */
export function WorkspaceTabStrip() {
  const gt = useGT();
  const { enabled: single, toggle } = useSingleWindow();
  const tabs = useWorkspaceLayoutStore((state) => state.tabs);
  const activeTabId = useWorkspaceLayoutStore((state) => state.activeTabId);
  const overview = useWorkspaceLayoutStore((state) => state.overview);
  const newWindow = useWorkspaceLayoutStore((state) => state.newWindow);
  const stepScreen = useWorkspaceLayoutStore((state) => state.stepScreen);
  const setOverview = useWorkspaceLayoutStore((state) => state.setOverview);
  const toggleNotes = useNotesStore((state) => state.toggle);
  const boardOpen = useBoardStore((state) => state.open);
  const toggleBoard = useBoardStore((state) => state.toggle);
  const activeIndex = tabs.findIndex((tab) => tab.id === activeTabId);
  return (
    <nav
      aria-label={gt`Screens`}
      className={cn(
        "drag-region flex h-9 shrink-0 items-center gap-1 overflow-x-clip border-b bg-muted/40 pl-2 wco:h-[max(2.25rem,var(--native-titlebar-height))] wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      <SavedWorkspacesMenu />
      <button
        type="button"
        aria-pressed={boardOpen}
        onClick={toggleBoard}
        className={cn(BAR_BUTTON_CLASS, boardOpen && "bg-accent text-primary")}
      >
        <LayoutDashboardIcon className="size-3.5" />
        {gt`Control board`}
      </button>
      <button
        type="button"
        aria-pressed={single}
        onClick={toggle}
        className={cn(BAR_BUTTON_CLASS, single && "bg-accent text-primary")}
      >
        <AppWindowIcon className="size-3.5" />
        {single ? gt`Restore split view` : gt`Single window`}
      </button>
      {single ? null : (
        <>
          <button
            type="button"
            aria-label={gt`Previous screen`}
            className={BAR_BUTTON_CLASS}
            disabled={activeIndex <= 0}
            onClick={() => stepScreen(-1)}
          >
            <ChevronLeftIcon className="size-3.5" />
          </button>
          <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
            {tabs.map((tab, index) => (
              <ScreenThumbnail
                key={tab.id}
                tab={tab}
                index={index}
                active={tab.id === activeTabId}
              />
            ))}
          </div>
          <button
            type="button"
            aria-label={gt`Next screen`}
            className={BAR_BUTTON_CLASS}
            disabled={activeIndex >= tabs.length - 1}
            onClick={() => stepScreen(1)}
          >
            <ChevronRightIcon className="size-3.5" />
          </button>
          <button type="button" className={cn(BAR_BUTTON_CLASS, "ml-1")} onClick={newWindow}>
            <PlusIcon className="size-3.5" />
            {gt`New window`}
          </button>
          <button
            type="button"
            aria-pressed={overview}
            className={cn(BAR_BUTTON_CLASS, overview && "text-primary")}
            onClick={() => setOverview(!overview)}
          >
            <LayoutGridIcon className="size-3.5" />
            {gt`All windows`}
          </button>
          {isSecondaryWindow ? null : (
            <SharedTooltipTrigger
              label={gt`Move screen to another monitor`}
              render={
                <button
                  type="button"
                  aria-label={gt`Move screen to another monitor`}
                  className={cn(BAR_BUTTON_CLASS, "ml-auto")}
                  onClick={() => void moveScreenToOtherMonitor()}
                >
                  <MonitorUpIcon className="size-3.5" />
                </button>
              }
            />
          )}
        </>
      )}
      <SharedTooltipTrigger
        label={gt`Notes`}
        render={
          <button
            type="button"
            aria-label={gt`Notes`}
            className={cn(BAR_BUTTON_CLASS, "mr-2", (isSecondaryWindow || single) && "ml-auto")}
            onClick={toggleNotes}
          >
            <NotebookPenIcon className="size-3.5" />
          </button>
        }
      />
      <NotesDrawer />
    </nav>
  );
}
