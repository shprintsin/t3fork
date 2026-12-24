import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  deriveThreadTitleSeed,
  type StartThreadTurnInput,
} from "@t3tools/client-runtime/operations";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  executeAtomQuery,
  isAtomCommandInterrupted,
  isAtomCommandOutcomeUnknown,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { resolveNewThreadEnvMode, resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { getMessages, msg } from "gt-react";

import { resolveNewDraftStartFromOrigin } from "../lib/chatThreadActions";
import { readT3ProjectFile } from "../lib/t3ProjectFileDefaults";
import { resolveProjectDefaultProviderModelSelection } from "../providerInstances";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readProject, readThreadShell, readThreadShells } from "../state/entities";
import { readUnloadedThreadCount } from "../state/olderSettledShelf";
import { environmentServerConfigsAtom } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { vcsEnvironment } from "../state/vcs";
import { DEFAULT_INTERACTION_MODE } from "../types";
import { readWorktreeBaseBranch } from "../worktreeRepositoryChoiceStore";
import { type QueueItem, queueItemSession } from "./sessionQueue.logic";

export type SendOutcome =
  | { readonly type: "started" }
  /** The server may have taken it: the reply was lost. */
  | { readonly type: "unconfirmed" }
  | { readonly type: "failed"; readonly error: string };

type SharedInput = Pick<StartThreadTurnInput, "commandId" | "threadId" | "message">;

/** The branch a new worktree starts from: the checkout's own, as a draft in this project picks. */
async function worktreeBaseBranch(project: EnvironmentProject): Promise<string> {
  const status = await executeAtomQuery(
    appAtomRegistry,
    vcsEnvironment.status({
      environmentId: project.environmentId,
      input: { cwd: project.workspaceRoot },
    }),
    { reportFailure: false, signal: AbortSignal.timeout(15_000) },
  );
  const branch = status._tag === "Success" && status.value.isRepo ? status.value.refName : null;
  return branch ?? (readWorktreeBaseBranch(project) || "HEAD");
}

/** A new session with the project's own default model, permissions and workspace; null without a model. */
async function newSessionInput(
  shared: SharedInput,
  project: EnvironmentProject,
  title: string,
): Promise<StartThreadTurnInput | null> {
  const { environmentId } = project;
  const config = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId);
  if (config === undefined) return null;
  const serverSettings = config.settings ?? DEFAULT_SERVER_SETTINGS;
  const { settings } = resolveProjectSettings(serverSettings, project.id, project);
  const modelSelection = resolveNewThreadModelSelection({
    defaultSelection:
      settings.defaultModelSelection ??
      resolveProjectDefaultProviderModelSelection(config.providers, serverSettings, project.id),
    fallbackSelection: serverSettings.fallbackModelSelection ?? null,
    providers: config.providers,
    settings: serverSettings,
    projectId: project.id,
    now: Date.now(),
  }).selection;
  if (modelSelection === null) return null;
  const projectFile =
    settings.defaultThreadEnvMode === null
      ? await readT3ProjectFile(environmentId, project.workspaceRoot, AbortSignal.timeout(15_000))
      : null;
  const envMode = resolveNewThreadEnvMode({
    projectSettings: resolveProjectSettings(serverSettings, project.id, project, projectFile),
    workspaceRoot: project.workspaceRoot,
    newProjectsRoot: config.newProjectsRoot,
    projectHasThreads:
      readThreadShells().some(
        (thread) => thread.environmentId === environmentId && thread.projectId === project.id,
      ) || readUnloadedThreadCount([{ environmentId, id: project.id }], []) > 0,
  });
  const modes = {
    runtimeMode: settings.defaultRuntimeMode,
    interactionMode: DEFAULT_INTERACTION_MODE,
  };
  return {
    ...shared,
    ...modes,
    modelSelection,
    titleSeed: title,
    bootstrap: {
      createThread: {
        ...modes,
        projectId: project.id,
        title,
        modelSelection,
        branch: null,
        worktreePath: null,
        createdAt: new Date().toISOString(),
      },
      ...(envMode === "worktree"
        ? {
            prepareWorktree: {
              projectCwd: project.workspaceRoot,
              baseBranch: await worktreeBaseBranch(project),
              ...(resolveNewDraftStartFromOrigin({
                envMode,
                newWorktreesStartFromOrigin: settings.newWorktreesStartFromOrigin,
              })
                ? { startFromOrigin: true }
                : {}),
            },
            runSetupScript: true,
          }
        : {}),
    },
  };
}

export async function sendQueueItem(item: QueueItem): Promise<SendOutcome> {
  const m = await getMessages();
  const { environmentId, threadId } = queueItemSession(item);
  if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) {
    return {
      type: "failed",
      error: m(msg("This connection cannot change threads or projects.")),
    };
  }
  const shared: SharedInput = {
    commandId: item.commandId,
    threadId,
    message: { messageId: item.messageId, role: "user", text: item.prompt, attachments: [] },
  };
  let input: StartThreadTurnInput | null = null;
  if (item.target.kind === "thread") {
    const thread = readThreadShell(item.target.ref);
    if (thread !== null) {
      input = {
        ...shared,
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        // Never steers or interrupts a run the user started there meanwhile.
        dispatchMode: "queue",
      };
    }
  } else {
    const project = readProject(item.target);
    if (project !== null) {
      const title = deriveThreadTitleSeed({ text: item.prompt, attachments: [] }, m);
      input = await newSessionInput(shared, project, title);
    }
  }
  if (input === null) {
    return {
      type: "failed",
      error: m(msg("The session, project or its default model is missing.")),
    };
  }
  const result = await runAtomCommand(
    appAtomRegistry,
    threadEnvironment.startTurn,
    { environmentId, input },
    { reportFailure: false },
  );
  if (result._tag === "Success") return { type: "started" };
  const error = squashAtomCommandFailure(result);
  // The client's own timeout also reports the environment as unavailable, after it sent the command.
  const unavailable =
    error instanceof Error && "_tag" in error && error._tag === "EnvironmentRpcUnavailableError";
  if (unavailable || isAtomCommandInterrupted(result) || isAtomCommandOutcomeUnknown(result)) {
    return { type: "unconfirmed" };
  }
  return {
    type: "failed",
    error: thrownErrorMessage(error, m) ?? m(msg("Failed to send message.")),
  };
}
