import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import { getMessages, msg } from "gt-react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { DraftId } from "../composerDraftStore";
import { resolveStorage } from "../lib/storage";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentThreadShells, threadEnvironment } from "../state/threads";

const STORAGE_KEY = "t3fork:manager-session:v1";

export interface ManagerSession {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly draftId: DraftId;
  readonly named: boolean;
}

function isManagerSession(value: unknown): value is ManagerSession {
  const session = value as Partial<ManagerSession> | null | undefined;
  return (
    typeof session?.environmentId === "string" &&
    typeof session.threadId === "string" &&
    typeof session.draftId === "string" &&
    typeof session.named === "boolean"
  );
}

export const useManagerSessionStore = create<{ readonly session: ManagerSession | null }>()(
  persist((): { readonly session: ManagerSession | null } => ({ session: null }), {
    name: STORAGE_KEY,
    storage: createJSONStorage(() =>
      resolveStorage(typeof window === "undefined" ? null : window.localStorage),
    ),
    version: 1,
    merge: (persisted, current) => {
      const session = (persisted as { session?: unknown } | undefined)?.session;
      return isManagerSession(session) ? { session } : current;
    },
  }),
);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY || event.storageArea !== window.localStorage) return;
    void useManagerSessionStore.persist.rehydrate();
  });
}

const unnamedSessionAtom = Atom.make((get): ManagerSession | null => {
  get.addFinalizer(useManagerSessionStore.subscribe(({ session }) => get.setSelf(session)));
  return useManagerSessionStore.getState().session;
});

const startedUnnamedSessionAtom = Atom.make((get) => {
  const session = get(unnamedSessionAtom);
  if (session === null || session.named) return null;
  return get(environmentThreadShells.threadShellAtom(session))?.latestRun ? session : null;
});

/** A draft has no title of its own, so the session is named once its first message starts it. */
export function startManagerSessionNaming(): () => void {
  return appAtomRegistry.subscribe(
    startedUnnamedSessionAtom,
    (session) => {
      if (session === null) return;
      void getMessages().then((m) => {
        useManagerSessionStore.setState({ session: { ...session, named: true } });
        return runAtomCommand(appAtomRegistry, threadEnvironment.updateMetadata, {
          environmentId: session.environmentId,
          input: {
            threadId: session.threadId,
            title: m(msg({ context: "title of the session that oversees the others" })`Manager`),
          },
        });
      });
    },
    { immediate: true },
  );
}
