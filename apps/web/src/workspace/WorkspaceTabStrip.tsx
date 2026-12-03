import { Columns2Icon, PlusIcon, XIcon } from "lucide-react";
import { useGT } from "gt-react";

import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { cn } from "../lib/utils";
import { useQuietThreadShell } from "../state/entities";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";
import { focusedPane, listPanes, type WorkspaceTab } from "./workspaceLayout";
import { useWorkspaceLayoutStore } from "./workspaceLayoutStore";

function TabTitle({ tab }: { tab: WorkspaceTab }) {
  const gt = useGT();
  const target =
    focusedPane(tab).target ?? listPanes(tab.root).find((pane) => pane.target)?.target ?? null;
  const shell = useQuietThreadShell(target?.kind === "server" ? target.threadRef : null);
  if (target === null) return gt`New tab`;
  if (target.kind === "draft") return gt`New thread`;
  return shell?.title ?? gt`Thread`;
}

function WorkspaceTabButton({ tab, active }: { tab: WorkspaceTab; active: boolean }) {
  const gt = useGT();
  const activateTab = useWorkspaceLayoutStore((state) => state.activateTab);
  const closeTab = useWorkspaceLayoutStore((state) => state.closeTab);
  const paneCount = listPanes(tab.root).length;
  return (
    <div
      role="tab"
      aria-selected={active}
      className={cn(
        "group/tab relative flex h-7 max-w-52 min-w-24 shrink items-center gap-1 rounded-t-md pr-1 pl-2.5 text-xs [-webkit-app-region:no-drag]",
        active
          ? "bg-background text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
      onAuxClick={(event) => {
        if (event.button === 1) closeTab(tab.id);
      }}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
        onClick={() => activateTab(tab.id)}
      >
        {paneCount > 1 ? <Columns2Icon className="size-3 shrink-0 opacity-70" /> : null}
        <span className="truncate">
          <TabTitle tab={tab} />
        </span>
      </button>
      <button
        type="button"
        aria-label={gt`Close tab`}
        className={cn(
          "flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm hover:bg-muted",
          active ? "opacity-100" : "opacity-0 group-hover/tab:opacity-100",
        )}
        onClick={() => closeTab(tab.id)}
      >
        <XIcon className="size-3" />
      </button>
    </div>
  );
}

export function WorkspaceTabStrip() {
  const gt = useGT();
  const tabs = useWorkspaceLayoutStore((state) => state.tabs);
  const activeTabId = useWorkspaceLayoutStore((state) => state.activeTabId);
  const newTab = useWorkspaceLayoutStore((state) => state.newTab);
  return (
    <div
      role="tablist"
      aria-label={gt`Tabs`}
      className={cn(
        "drag-region flex h-9 shrink-0 items-end gap-0.5 overflow-hidden border-b bg-muted/40 pl-2 wco:h-[max(2.25rem,var(--native-titlebar-height))] wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      {tabs.map((tab) => (
        <WorkspaceTabButton key={tab.id} tab={tab} active={tab.id === activeTabId} />
      ))}
      <SharedTooltipTrigger
        label={gt`New tab`}
        render={
          <button
            type="button"
            aria-label={gt`New tab`}
            className="mb-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            onClick={newTab}
          >
            <PlusIcon className="size-3.5" />
          </button>
        }
      />
    </div>
  );
}
