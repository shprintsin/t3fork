import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderApprovalDecision } from "@t3tools/contracts/providerPolicy";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";

import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { useThreadActions } from "../hooks/useThreadActions";
import { newMessageId } from "../lib/utils";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { buildThreadRouteParams } from "../threadRoutes";
import { DEFAULT_INTERACTION_MODE } from "../types";
import { useWorkspaceLayoutStore } from "../workspace/workspaceLayoutStore";
import { isBoardWindow, sendThreadToMainWindow } from "../workspace/workspaceWindows";
import { useBoardStore } from "./boardStore";

const refOf = (shell: EnvironmentThreadShell) => scopeThreadRef(shell.environmentId, shell.id);

/** What a card can do, through the commands the chat and the sidebar use. */
export function useBoardActions() {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const { settleThread, snoozeThread, unsnoozeThread } = useThreadActions();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const respondToApproval = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const report = (result: AtomCommandResult<unknown, unknown>, title: string): boolean => {
    if (result._tag === "Success") return true;
    if (!isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
            gt`An error occurred.`,
        }),
      );
    }
    return false;
  };
  return {
    open: async (shell: EnvironmentThreadShell) => {
      const threadRef = refOf(shell);
      if (isBoardWindow && (await sendThreadToMainWindow({ kind: "server", threadRef }))) return;
      useWorkspaceLayoutStore.getState().setOverview(false);
      useBoardStore.getState().setOpen(false);
      await navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(threadRef),
      });
    },
    settle: async (shell: EnvironmentThreadShell) =>
      report(await settleThread(refOf(shell)), gt`Failed to settle thread`),
    snooze: async (shell: EnvironmentThreadShell, snoozedUntil: string) =>
      report(await snoozeThread(refOf(shell), snoozedUntil), gt`Failed to snooze thread`),
    wake: async (shell: EnvironmentThreadShell) =>
      report(await unsnoozeThread(refOf(shell)), gt`Failed to wake thread`),
    stop: async (shell: EnvironmentThreadShell) =>
      report(
        await interruptTurn({
          environmentId: shell.environmentId,
          input: { threadId: shell.id },
        }),
        gt`Failed to interrupt the current turn.`,
      ),
    send: async (shell: EnvironmentThreadShell, text: string) =>
      report(
        await startTurn({
          environmentId: shell.environmentId,
          input: {
            threadId: shell.id,
            message: { messageId: newMessageId(), role: "user", text, attachments: [] },
            runtimeMode: shell.runtimeMode,
            interactionMode: DEFAULT_INTERACTION_MODE,
          },
        }),
        gt`Failed to send message.`,
      ),
    respond: async (
      thread: ScopedThreadRef,
      requestId: RuntimeRequestId,
      decision: ProviderApprovalDecision,
    ) =>
      report(
        await respondToApproval({
          environmentId: thread.environmentId,
          input: { threadId: thread.threadId, requestId, decision },
        }),
        gt`Failed to submit approval decision.`,
      ),
  };
}

export type BoardActions = ReturnType<typeof useBoardActions>;
