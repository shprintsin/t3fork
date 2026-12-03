import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { ThreadRouteView } from "../components/ThreadRouteView";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { SidebarInset } from "../components/ui/sidebar";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { retainThreadFindForRoute } from "../components/chat/threadFindStore";
import { ThreadLinkPrompt } from "../components/promptLinks/ThreadLinkPrompt";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { WorkspaceFrame } from "../workspace/WorkspaceFrame";
import { PaneDropOverlay, WorkspacePanes } from "../workspace/WorkspacePanes";
import { WorkspaceViewport } from "../workspace/WorkspaceViewport";
import { useWorkspaceRouteSync } from "../workspace/useWorkspaceRouteSync";
import { activeTab, listPanes } from "../workspace/workspaceLayout";
import { useWorkspaceLayoutStore } from "../workspace/workspaceLayoutStore";

function ChatRouteLayout() {
  // Render both routes here so draft promotion keeps the same ChatView mounted.
  const { shownTarget, modalOpen } = useShownThreadRouteTarget();
  useWorkspaceRouteSync(shownTarget, modalOpen);
  const split = useWorkspaceLayoutStore((state) => listPanes(activeTab(state).root).length > 1);
  const soloPaneId = useWorkspaceLayoutStore((state) => activeTab(state).focusedPaneId);
  return (
    <>
      {shownTarget?.kind === "server" && !modalOpen ? (
        <ThreadLinkPrompt threadRef={shownTarget.threadRef} />
      ) : null}
      <WorkspaceFrame>
        {split ? (
          <WorkspacePanes modalOpen={modalOpen} routeShowsThread={shownTarget !== null} />
        ) : (
          <WorkspaceViewport className="flex-1" data-workspace-pane={soloPaneId}>
            {shownTarget ? (
              <ThreadRouteView target={shownTarget} background={modalOpen} />
            ) : modalOpen ? (
              <SidebarInset className="h-dvh" />
            ) : (
              <Outlet />
            )}
            <PaneDropOverlay paneId={soloPaneId} />
          </WorkspaceViewport>
        )}
      </WorkspaceFrame>
      {modalOpen ? <Outlet /> : null}
      <GlobalVoiceInputIndicator hidden={modalOpen} />
    </>
  );
}

export const Route = createFileRoute("/_chat")({
  beforeLoad: async ({ context, location }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
    return { appModalPage: isAppModalPage(location.pathname) };
  },
  component: ChatRouteLayout,
  // Every match carries the whole location's params, so this layout sees the thread route's too.
  onEnter: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onStay: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onLeave: () => retainThreadFindForRoute({ modalPage: false, threadRef: null }),
});

function retainThreadFindForRouteMatch(
  modalPage: boolean,
  params: Partial<Record<"environmentId" | "threadId", string>>,
) {
  const target = resolveThreadRouteTarget(params);
  retainThreadFindForRoute({
    modalPage,
    threadRef: target?.kind === "server" ? target.threadRef : null,
  });
}
