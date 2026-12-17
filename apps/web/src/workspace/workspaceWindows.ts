import { randomUUID } from "../lib/utils";
import type { ThreadRouteTarget } from "../threadRoutes";

/**
 * A pane window is a second app window that holds threads moved out of the main one. It keeps its
 * own layout in sessionStorage, which belongs to that one window and survives its reloads.
 */
const PANE_WINDOW_PARAM = "paneWindow";
const PANE_WINDOW_SESSION_KEY = "t3fork:pane-window";
const HANDOFF_CHANNEL = "t3fork:workspace-windows";
const HANDOFF_TIMEOUT_MS = 1_500;

type HandoffMessage =
  | { readonly type: "adopt"; readonly requestId: string; readonly target: ThreadRouteTarget }
  | { readonly type: "adopted"; readonly requestId: string };

/** The pane-window marker in a URL's query, or in its hash's query under hash history. */
export function paneWindowIdFromUrl(href: string): string | null {
  const url = URL.parse(href);
  if (url === null) return null;
  const fromSearch = url.searchParams.get(PANE_WINDOW_PARAM);
  if (fromSearch) return fromSearch;
  const query = url.hash.indexOf("?");
  if (query === -1) return null;
  return new URLSearchParams(url.hash.slice(query + 1)).get(PANE_WINDOW_PARAM) || null;
}

/** The in-app route that opens a server thread in a new pane window. */
export function paneWindowRoute(
  target: Extract<ThreadRouteTarget, { kind: "server" }>,
  windowId: string,
): string {
  const { environmentId, threadId } = target.threadRef;
  const search = new URLSearchParams({ [PANE_WINDOW_PARAM]: windowId });
  return `/${encodeURIComponent(environmentId)}/${encodeURIComponent(threadId)}?${search}`;
}

function readSessionStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

function resolvePaneWindowId(): string | null {
  if (typeof window === "undefined") return null;
  const session = readSessionStorage();
  const fromUrl = paneWindowIdFromUrl(window.location.href);
  try {
    if (fromUrl !== null) session?.setItem(PANE_WINDOW_SESSION_KEY, fromUrl);
    return fromUrl ?? session?.getItem(PANE_WINDOW_SESSION_KEY) ?? null;
  } catch {
    return fromUrl;
  }
}

/** Null in the main window. */
const paneWindowId = resolvePaneWindowId();

export const isPaneWindow = paneWindowId !== null;

/** Where this window keeps its layout: the main window shares localStorage, a pane window does not. */
export function workspaceLayoutStorage(): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  return isPaneWindow ? readSessionStorage() : window.localStorage;
}

/** A browser copies sessionStorage into windows it opens, so each pane window keys its own layout. */
export function workspaceLayoutStorageKey(baseKey: string): string {
  return paneWindowId === null ? baseKey : `${baseKey}:${paneWindowId}`;
}

function isServerTarget(
  target: ThreadRouteTarget | null,
): target is Extract<ThreadRouteTarget, { kind: "server" }> {
  return target?.kind === "server";
}

/** Drafts live in this window's composer store, so only saved threads can move between windows. */
export function canMovePaneToWindow(target: ThreadRouteTarget | null): boolean {
  return isServerTarget(target);
}

/**
 * Opens the thread in a new window and hands its pane over. Desktop opens a native window that can
 * be dragged to another monitor; a browser opens a window of its own.
 */
export async function openThreadInNewWindow(
  target: ThreadRouteTarget | null,
  /** A screen point to open the window at, such as where a pane was dropped. */
  at?: { x: number; y: number },
): Promise<boolean> {
  if (!isServerTarget(target)) return false;
  const route = paneWindowRoute(target, randomUUID());
  const bridge = window.desktopBridge;
  if (bridge?.openPaneWindow) {
    await bridge.openPaneWindow(route, at);
    return true;
  }
  const features = at ? `popup,left=${Math.round(at.x)},top=${Math.round(at.y)}` : "popup";
  const opened = window.open(route, "_blank", features);
  if (opened === null) return false;
  opened.opener = null;
  return true;
}

/** Hands a pane's thread back to the main window; false when no main window answered. */
export async function sendThreadToMainWindow(target: ThreadRouteTarget): Promise<boolean> {
  if (typeof BroadcastChannel === "undefined") return false;
  const channel = new BroadcastChannel(HANDOFF_CHANNEL);
  const requestId = randomUUID();
  try {
    return await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), HANDOFF_TIMEOUT_MS);
      channel.addEventListener("message", (event: MessageEvent<HandoffMessage>) => {
        if (event.data?.type !== "adopted" || event.data.requestId !== requestId) return;
        clearTimeout(timer);
        resolve(true);
      });
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is same-origin and takes no target
      channel.postMessage({ type: "adopt", requestId, target } satisfies HandoffMessage);
    });
  } finally {
    channel.close();
  }
}

/** The main window takes in threads that pane windows send back. */
export function startWorkspaceWindowHandoff(
  adopt: (target: ThreadRouteTarget) => void,
  isTarget: (value: unknown) => value is ThreadRouteTarget | null,
): () => void {
  if (isPaneWindow || typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(HANDOFF_CHANNEL);
  channel.addEventListener("message", (event: MessageEvent<HandoffMessage>) => {
    const message = event.data;
    if (message?.type !== "adopt" || !isTarget(message.target) || message.target === null) return;
    adopt(message.target);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is same-origin and takes no target
    channel.postMessage({ type: "adopted", requestId: message.requestId } satisfies HandoffMessage);
    // Renderer focus() cannot raise an Electron window; the desktop bridge can.
    if (window.desktopBridge) void window.desktopBridge.revealWindow().catch(() => undefined);
    else window.focus();
  });
  return () => channel.close();
}
