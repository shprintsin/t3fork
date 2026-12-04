import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { T } from "gt-react";
import { MessageSquareIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ProjectFavicon } from "../components/ProjectFavicon";
import { sortScopedProjectsForSidebar } from "../components/Sidebar.logic";
import { SidebarInset } from "../components/ui/sidebar";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { activeTab, listPanes, targetKey } from "./workspaceLayout";
import { useWorkspaceLayoutStore } from "./workspaceLayoutStore";

const RECENT_THREAD_COUNT = 8;

function LauncherRow({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-8 w-full min-w-0 items-center gap-2 px-2 text-left text-sm text-foreground hover:bg-accent"
    >
      {children}
    </button>
  );
}

function LauncherSection({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h3 className="px-2 text-xs font-medium text-muted-foreground">{title}</h3>
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

/**
 * An empty pane offers what fills it: a new thread in a project, or a recent thread. Pressing the
 * pane focuses it first, so the navigation lands here.
 */
export function EmptyPaneLauncher() {
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const handleNewThread = useNewThreadHandler();
  const navigate = useNavigate();
  const shownKeys = useWorkspaceLayoutStore((state) =>
    listPanes(activeTab(state).root)
      .map((pane) => targetKey(pane.target))
      .join("\n"),
  );
  const shown = new Set(shownKeys.split("\n"));
  const openProjects = sortScopedProjectsForSidebar(
    projects.filter((project) => project.archivedAt == null),
    threads,
    "updated_at",
  );
  const recentThreads = threads
    .filter((thread) => thread.archivedAt === null)
    .map((thread) => ({ thread, ref: scopeThreadRef(thread.environmentId, thread.id) }))
    .filter(({ ref }) => !shown.has(targetKey({ kind: "server", threadRef: ref }) ?? ""))
    .toSorted((a, b) => b.thread.updatedAt.localeCompare(a.thread.updatedAt))
    .slice(0, RECENT_THREAD_COUNT);
  const projectTitle = new Map(
    projects.map((project) => [`${project.environmentId}\u0000${project.id}`, project.title]),
  );

  return (
    <SidebarInset className="h-full overflow-y-auto scrollbar-gutter-both">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10">
        {openProjects.length > 0 ? (
          <LauncherSection title={<T>New thread in</T>}>
            {openProjects.map((project) => (
              <LauncherRow
                key={`${project.environmentId}:${project.id}`}
                onClick={() =>
                  void handleNewThread(scopeProjectRef(project.environmentId, project.id))
                }
              >
                <ProjectFavicon project={project} className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{project.title}</span>
                <PlusIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              </LauncherRow>
            ))}
          </LauncherSection>
        ) : null}
        {recentThreads.length > 0 ? (
          <LauncherSection title={<T>Recent threads</T>}>
            {recentThreads.map(({ thread, ref }) => (
              <LauncherRow
                key={`${thread.environmentId}:${thread.id}`}
                onClick={() =>
                  void navigate({
                    to: "/$environmentId/$threadId",
                    params: buildThreadRouteParams(ref),
                  })
                }
              >
                <MessageSquareIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                <span className="max-w-32 shrink-0 truncate text-xs text-muted-foreground">
                  {projectTitle.get(`${thread.environmentId}\u0000${thread.projectId}`)}
                </span>
              </LauncherRow>
            ))}
          </LauncherSection>
        ) : null}
      </div>
    </SidebarInset>
  );
}
