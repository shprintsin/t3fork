import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

import { useBoardStore } from "../board/boardStore";
import { useComposerDraftStore } from "../composerDraftStore";
import { randomUUID } from "../lib/utils";
import {
  listPanes,
  type OpenWindow,
  openWindows,
  paneColorValue,
  targetKey,
} from "./workspaceLayout";
import { useSingleWindow, useWorkspaceLayoutStore } from "./workspaceLayoutStore";

/** Each app window tells the others which threads it has open, so a pick can go to that window. */
const CHANNEL = "t3fork:open-windows";
const SHOW_TIMEOUT_MS = 500;

type Message =
  | { readonly type: "hello" }
  | { readonly type: "open"; readonly from: string; readonly windows: readonly OpenWindow[] }
  | {
      readonly type: "show";
      readonly to: string;
      readonly requestId: string;
      readonly key: string;
    }
  | { readonly type: "shown"; readonly requestId: string };

const appWindowId = randomUUID();
let channel: BroadcastChannel | null = null;

/** What the other app windows have open, by app window. */
export const useOtherAppWindows = create<Readonly<Record<string, readonly OpenWindow[]>>>(
  () => ({}),
);

function post(message: Message) {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is same-origin and takes no target
  channel?.postMessage(message);
}

function forgetAppWindow(id: string) {
  const { [id]: _gone, ...rest } = useOtherAppWindows.getState();
  useOtherAppWindows.setState(rest, true);
}

/** None in single window mode, where a pick shows in place and never moves between windows. */
function ownWindows(): OpenWindow[] {
  return useSingleWindow.getState().enabled ? [] : openWindows(useWorkspaceLayoutStore.getState());
}

function showWindow(key: string): boolean {
  if (useSingleWindow.getState().enabled) return false;
  const { tabs, pickWindow } = useWorkspaceLayoutStore.getState();
  const pane = tabs
    .flatMap((tab) => listPanes(tab.root))
    .find((candidate) => targetKey(candidate.target) === key);
  if (!pane) return false;
  pickWindow(pane.id);
  useBoardStore.getState().setOpen(false);
  // Renderer focus() cannot raise an Electron window; the desktop bridge can.
  if (window.desktopBridge) void window.desktopBridge.revealWindow().catch(() => undefined);
  else window.focus();
  return true;
}

function askToShow(appWindow: string, key: string): Promise<boolean> {
  const target = channel;
  if (target === null) return Promise.resolve(false);
  const requestId = randomUUID();
  return new Promise((resolve) => {
    const finish = (shown: boolean) => {
      clearTimeout(timer);
      target.removeEventListener("message", onMessage);
      // A window that never answered is gone, whatever it last said.
      if (!shown) forgetAppWindow(appWindow);
      resolve(shown);
    };
    const onMessage = (event: MessageEvent<Message>) => {
      if (event.data?.type === "shown" && event.data.requestId === requestId) finish(true);
    };
    const timer = setTimeout(() => finish(false), SHOW_TIMEOUT_MS);
    target.addEventListener("message", onMessage);
    post({ type: "show", to: appWindow, requestId, key });
  });
}

/**
 * Goes to the window that shows a thread, in whichever app window that is. `navigate` runs for a
 * thread no other app window shows better: the layout then focuses its window or opens one.
 */
export function openThreadWindow(
  threadRef: ScopedThreadRef,
  navigate: () => Promise<void>,
): Promise<void> {
  const target = { kind: "server", threadRef } as const;
  const key = scopedThreadKey(threadRef);
  const layout = useWorkspaceLayoutStore.getState();
  if (layout.overview) layout.setOverview(false);
  if (useSingleWindow.getState().enabled) return navigate();
  const openHere = () => {
    const { routeKey, adoptThread } = useWorkspaceLayoutStore.getState();
    // With an empty window focused the route still names the last thread, so no navigation follows.
    if (routeKey === key) adoptThread(target);
    return navigate();
  };
  const here = openWindows(layout).filter((shown) => shown.key === key);
  if (here.some((shown) => shown.visible)) return openHere();
  const others = Object.entries(useOtherAppWindows.getState());
  const holding = (test: (shown: OpenWindow) => boolean) =>
    others.find(([, windows]) => windows.some((shown) => shown.key === key && test(shown)))?.[0];
  const elsewhere =
    holding((shown) => shown.visible) ?? (here.length > 0 ? undefined : holding(() => true));
  if (elsewhere === undefined) return openHere();
  return askToShow(elsewhere, key).then((shown) => (shown ? undefined : openHere()));
}

export interface WindowMark {
  /** The color of the window's title bar. */
  readonly color: string;
  /** False when it is minimized or on a screen no app window shows. */
  readonly visible: boolean;
}

/** The window that shows a thread or draft, for a list to mark it; null when none does. */
export function useWindowMark(key: string): WindowMark | null {
  const single = useSingleWindow((state) => state.enabled);
  const own = useWorkspaceLayoutStore(useShallow((state) => pickWindowOf(openWindows(state), key)));
  const other = useOtherAppWindows(
    useShallow((state) => pickWindowOf(Object.values(state).flat(), key)),
  );
  const shown = own?.visible && !single ? own : other?.visible ? other : (own ?? other);
  if (shown === null) return null;
  return {
    color: paneColorValue(shown.color),
    visible: shown.visible && !(single && shown === own),
  };
}

function pickWindowOf(windows: readonly OpenWindow[], key: string): OpenWindow | null {
  const matches = windows.filter((shown) => shown.key === key);
  return matches.find((shown) => shown.visible) ?? matches[0] ?? null;
}

/**
 * A draft sent from a window that lost focus never navigates to its thread. Its window follows
 * here; the focused one follows the route.
 */
function followSentDrafts() {
  return useComposerDraftStore.subscribe((state, previous) => {
    if (state.promotedDraftRedirects === previous.promotedDraftRedirects) return;
    useWorkspaceLayoutStore.getState().followSentDrafts(state.promotedDraftRedirects);
  });
}

/** Keeps the app windows told of each other's threads, for the life of this window. */
export function startOpenWindows(): () => void {
  const stopDrafts = followSentDrafts();
  if (typeof BroadcastChannel === "undefined") return stopDrafts;
  channel = new BroadcastChannel(CHANNEL);
  let sent = "";
  const publish = (always = false) => {
    const windows = ownWindows();
    const next = JSON.stringify(windows);
    if (!always && next === sent) return;
    sent = next;
    post({ type: "open", from: appWindowId, windows });
  };
  channel.addEventListener("message", (event: MessageEvent<Message>) => {
    const message = event.data;
    if (message?.type === "hello") publish(true);
    else if (message?.type === "open") {
      if (message.windows.length === 0) forgetAppWindow(message.from);
      else useOtherAppWindows.setState({ [message.from]: message.windows });
    } else if (message?.type === "show" && message.to === appWindowId && showWindow(message.key)) {
      post({ type: "shown", requestId: message.requestId });
    }
  });
  const stopLayout = useWorkspaceLayoutStore.subscribe(() => publish());
  const stopSingle = useSingleWindow.subscribe(() => publish());
  const onHide = () => post({ type: "open", from: appWindowId, windows: [] });
  // A page restored from the back-forward cache is open again.
  const onShow = () => publish(true);
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  post({ type: "hello" });
  publish(true);
  return () => {
    onHide();
    stopDrafts();
    stopLayout();
    stopSingle();
    window.removeEventListener("pagehide", onHide);
    window.removeEventListener("pageshow", onShow);
    channel?.close();
    channel = null;
  };
}
