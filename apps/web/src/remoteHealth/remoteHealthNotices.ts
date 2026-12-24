import { connectionStatusTitle } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AnyRouter } from "@tanstack/react-router";
import { msg } from "gt-react";

import { toastManager } from "../components/ui/toast";
import type { MessageResolver } from "../i18n/messages";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentPresentations } from "../state/presentation";
import { localEnvironmentIdAtom } from "../state/primaryEnvironment";
import { serverEnvironment } from "../state/server";
import { resolveThreadRouteRef } from "../threadRoutes";
import { activeTab, listPanes, visibleRoot } from "../workspace/workspaceLayout";
import { useSingleWindow, useWorkspaceLayoutStore } from "../workspace/workspaceLayoutStore";
import { isSecondaryWindow } from "../workspace/workspaceWindows";
import { connectionSinceAtom, unhealthyEnvironments } from "./remoteHealthState";

const DOWN_GRACE_MS = 20_000;

/** A shown session's composer already has a banner saying its machine does not answer. */
function hasSessionOnScreen(router: AnyRouter, environmentId: EnvironmentId): boolean {
  const route = resolveThreadRouteRef(router.state.matches.at(-1)?.params ?? {});
  if (route?.environmentId === environmentId) return true;
  if (useSingleWindow.getState().enabled) return false;
  return listPanes(visibleRoot(activeTab(useWorkspaceLayoutStore.getState()))).some(
    ({ target }) => target?.kind === "server" && target.threadRef.environmentId === environmentId,
  );
}

/** Tells the user once when a remote machine drops and stays down, and once when it is back. */
export function startRemoteHealthNotices(router: AnyRouter, m: MessageResolver): () => void {
  if (isSecondaryWindow) return () => undefined;
  const seenOnline = new Set<EnvironmentId>();
  const pending = new Map<EnvironmentId, ReturnType<typeof setTimeout>>();
  const announced = new Map<EnvironmentId, ReturnType<typeof toastManager.add>>();

  const cancel = (environmentId: EnvironmentId) => {
    clearTimeout(pending.get(environmentId));
    pending.delete(environmentId);
  };

  const arm = (environmentId: EnvironmentId) =>
    pending.set(
      environmentId,
      setTimeout(() => announceDown(environmentId), DOWN_GRACE_MS),
    );

  const announceDown = (environmentId: EnvironmentId) => {
    pending.delete(environmentId);
    const presentations = appAtomRegistry.get(environmentPresentations.presentationsAtom);
    const environment = presentations.get(environmentId);
    if (environment === undefined) return;
    const updating =
      appAtomRegistry.get(serverEnvironment.updateStateAtom(environmentId)).status === "running";
    if (updating || environment.connection.phase === "connecting") {
      arm(environmentId);
      return;
    }
    // One chance per drop, whether or not it is announced.
    seenOnline.delete(environmentId);
    if (!unhealthyEnvironments(presentations).includes(environment)) return;
    if (hasSessionOnScreen(router, environmentId)) return;
    announced.set(
      environmentId,
      toastManager.add({
        type: "warning",
        title: m(msg`Lost connection to ${{ name: environment.entry.target.label }}`),
        description: connectionStatusTitle(environment.connection, m),
      }),
    );
  };

  const unsubscribeSince = appAtomRegistry.subscribe(connectionSinceAtom, () => undefined, {
    immediate: true,
  });
  const unsubscribe = appAtomRegistry.subscribe(
    environmentPresentations.presentationsAtom,
    (presentations) => {
      const localEnvironmentId = appAtomRegistry.get(localEnvironmentIdAtom);
      for (const environmentId of new Set([...seenOnline, ...announced.keys()])) {
        if (presentations.get(environmentId)?.entry.enabled) continue;
        cancel(environmentId);
        seenOnline.delete(environmentId);
        announced.delete(environmentId);
      }
      for (const [environmentId, { connection, entry }] of presentations) {
        if (!entry.enabled || environmentId === localEnvironmentId) continue;
        if (connection.phase === "connected") {
          cancel(environmentId);
          seenOnline.add(environmentId);
          const toastId = announced.get(environmentId);
          if (toastId === undefined) continue;
          announced.delete(environmentId);
          toastManager.close(toastId);
          toastManager.add({
            type: "success",
            title: m(msg`${{ name: entry.target.label }} is back online`),
          });
        } else if (connection.phase === "offline") {
          // This device lost its network, which says nothing about the machine.
          cancel(environmentId);
        } else if (seenOnline.has(environmentId) && !pending.has(environmentId)) {
          arm(environmentId);
        }
      }
    },
    { immediate: true },
  );

  return () => {
    unsubscribe();
    unsubscribeSince();
    for (const timer of pending.values()) clearTimeout(timer);
  };
}
