import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import {
  buildDraftThreadRouteParams,
  buildThreadRouteParams,
  resolveThreadRouteTarget,
  type ThreadRouteTarget,
} from "../threadRoutes";
import { activeTab, focusedPane, listPanes, targetKey } from "./workspaceLayout";
import { useSingleWindow, useWorkspaceLayoutStore } from "./workspaceLayoutStore";

function navigateToTarget(router: AnyRouter, target: ThreadRouteTarget | null) {
  if (target === null) {
    void router.navigate({ to: "/", replace: true });
  } else if (target.kind === "server") {
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(target.threadRef),
      replace: true,
    });
  } else {
    void router.navigate({
      to: "/draft/$draftId",
      params: buildDraftThreadRouteParams(target.draftId),
      replace: true,
    });
  }
}

/**
 * The route always names the focused pane's thread, so the sidebar, the command palette and every
 * route-reading command act on that pane. A navigation puts its thread in the focused pane; a focus
 * change (click, shortcut, tab switch, split) navigates to the newly focused pane's thread.
 */
export function useWorkspaceRouteSync(shownTarget: ThreadRouteTarget | null, modalOpen: boolean) {
  const router = useRouter();
  const single = useSingleWindow((state) => state.enabled);
  const restoreFocus = useRef(single);
  const syncRoute = useWorkspaceLayoutStore((state) => state.syncRoute);
  const focusedTarget = useWorkspaceLayoutStore((state) => focusedPane(activeTab(state)).target);
  const splitTab = useWorkspaceLayoutStore((state) => listPanes(activeTab(state).root).length > 1);
  const focusedId = useWorkspaceLayoutStore((state) => {
    const tab = activeTab(state);
    return `${tab.id}/${tab.focusedPaneId}`;
  });
  const routeKey = targetKey(shownTarget);
  const focusedKey = targetKey(focusedTarget);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- copies router navigations into the pane layout store
  useEffect(() => {
    if (modalOpen) return;
    if (single) {
      restoreFocus.current = true;
      return;
    }
    if (restoreFocus.current) {
      restoreFocus.current = false;
      const saved = focusedPane(activeTab(useWorkspaceLayoutStore.getState())).target;
      if (targetKey(saved) !== routeKey) navigateToTarget(router, saved);
      return;
    }
    syncRoute(routeKey, shownTarget);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- shownTarget is identified by routeKey
  }, [modalOpen, routeKey, router, single, syncRoute]);

  const lastFocus = useRef(`${focusedId}:${focusedKey}`);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the router to a pane that gained focus outside a navigation
  useEffect(() => {
    // Screens can change under Settings; the route follows once Settings closes.
    if (single || modalOpen) return;
    // The navigation applied above may have moved focus on; the next render brings that focus here.
    const live = focusedPane(activeTab(useWorkspaceLayoutStore.getState())).target;
    if (targetKey(live) !== focusedKey) return;
    const focus = `${focusedId}:${focusedKey}`;
    if (lastFocus.current === focus) return;
    lastFocus.current = focus;
    // Projects keep one empty draft, so an empty split pane waits for a sidebar pick instead.
    if (focusedTarget === null && splitTab) return;
    const current = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
    if (targetKey(current) === focusedKey) return;
    navigateToTarget(router, focusedTarget);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- focusedTarget is identified by focusedKey
  }, [focusedId, focusedKey, modalOpen, router, single, splitTab]);
}
