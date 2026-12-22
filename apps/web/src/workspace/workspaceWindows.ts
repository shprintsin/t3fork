import { randomUUID } from "../lib/utils";
import type { ThreadRouteTarget } from "../threadRoutes";

/**
 * A pane window is a second app window that holds threads moved out of the main one. It keeps its
 * own layout in sessionStorage, which belongs to that one window and survives its reloads.
 *
 * A screen window, usually on another monitor, shows the main window's screens instead: both
 * windows edit one layout in localStorage, and each keeps in sessionStorage which screen it shows.
 */
const PANE_WINDOW_PARAM = "paneWindow";
const PANE_WINDOW_SESSION_KEY = "t3fork:pane-window";
const SCREEN_WINDOW_PARAM = "screenWindow";
const SCREEN_PARAM = "screen";
const SCREEN_WINDOW_SESSION_KEY = "t3fork:screen-window";
const SHOWN_SCREEN_SESSION_KEY = "t3fork:screen-window:shown";
const BOARD_WINDOW_PARAM = "boardWindow";
const BOARD_WINDOW_SESSION_KEY = "t3fork:board-window";
const HANDOFF_CHANNEL = "t3fork:workspace-windows";
const HANDOFF_TIMEOUT_MS = 1_500;

type HandoffMessage =
  | { readonly type: "adopt"; readonly requestId: string; readonly target: ThreadRouteTarget }
  | { readonly type: "adopted"; readonly requestId: string };

/** A parameter from a URL's query, or from its hash's query under hash history. */
function urlParam(href: string, name: string): string | null {
  const url = URL.parse(href);
  if (url === null) return null;
  const fromSearch = url.searchParams.get(name);
  if (fromSearch) return fromSearch;
  const query = url.hash.indexOf("?");
  if (query === -1) return null;
  return new URLSearchParams(url.hash.slice(query + 1)).get(name) || null;
}

/** The pane-window marker in a URL's query, or in its hash's query under hash history. */
export function paneWindowIdFromUrl(href: string): string | null {
  return urlParam(href, PANE_WINDOW_PARAM);
}

function routeFor(target: ThreadRouteTarget | null): string {
  if (target === null) return "/";
  if (target.kind === "draft") return `/draft/${encodeURIComponent(target.draftId)}`;
  const { environmentId, threadId } = target.threadRef;
  return `/${encodeURIComponent(environmentId)}/${encodeURIComponent(threadId)}`;
}

/** The in-app route that opens a server thread in a new pane window. */
export function paneWindowRoute(
  target: Extract<ThreadRouteTarget, { kind: "server" }>,
  windowId: string,
): string {
  return `${routeFor(target)}?${new URLSearchParams({ [PANE_WINDOW_PARAM]: windowId })}`;
}

function readSessionStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** The window's marker from its first URL, kept in sessionStorage so reloads keep it. */
function resolveWindowId(param: string, sessionKey: string): string | null {
  if (typeof window === "undefined") return null;
  const session = readSessionStorage();
  const fromUrl = urlParam(window.location.href, param);
  try {
    if (fromUrl !== null) session?.setItem(sessionKey, fromUrl);
    return fromUrl ?? session?.getItem(sessionKey) ?? null;
  } catch {
    return fromUrl;
  }
}

/** Null in the main window. */
const paneWindowId = resolveWindowId(PANE_WINDOW_PARAM, PANE_WINDOW_SESSION_KEY);

export const isPaneWindow = paneWindowId !== null;

export const isScreenWindow =
  !isPaneWindow && resolveWindowId(SCREEN_WINDOW_PARAM, SCREEN_WINDOW_SESSION_KEY) !== null;

/**
 * A pane window that opened on the control board. The marker is the window's own id, since a
 * browser copies sessionStorage into the windows it opens.
 */
export const isBoardWindow =
  isPaneWindow && resolveWindowId(BOARD_WINDOW_PARAM, BOARD_WINDOW_SESSION_KEY) === paneWindowId;

/** Any window but the main one, which alone runs app-wide work such as notifications. */
export const isSecondaryWindow = isPaneWindow || isScreenWindow;

if (isScreenWindow) {
  const screen = urlParam(window.location.href, SCREEN_PARAM);
  try {
    if (screen !== null) readSessionStorage()?.setItem(SHOWN_SCREEN_SESSION_KEY, screen);
  } catch {
    // Without sessionStorage the window shows the main window's screen.
  }
}

function withActiveTab(text: string, tabId: string): string {
  try {
    const value = JSON.parse(text) as { state?: { activeTabId?: unknown } };
    if (typeof value.state !== "object" || value.state === null) return text;
    return JSON.stringify({ ...value, state: { ...value.state, activeTabId: tabId } });
  } catch {
    return text;
  }
}

function activeTabOf(text: string | null): string | null {
  if (text === null) return null;
  try {
    const id = (JSON.parse(text) as { state?: { activeTabId?: unknown } }).state?.activeTabId;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

/** The main window's layout, read and written with this window's own shown screen. */
function screenWindowStorage(local: Storage): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const session = readSessionStorage();
  return {
    getItem: (name) => {
      const text = local.getItem(name);
      const shown = session?.getItem(SHOWN_SCREEN_SESSION_KEY) ?? null;
      return text === null || shown === null ? text : withActiveTab(text, shown);
    },
    setItem: (name, text) => {
      const shown = activeTabOf(text);
      if (shown !== null) session?.setItem(SHOWN_SCREEN_SESSION_KEY, shown);
      const mainShown = activeTabOf(local.getItem(name));
      local.setItem(name, mainShown === null ? text : withActiveTab(text, mainShown));
    },
    removeItem: (name) => local.removeItem(name),
  };
}

/** Where this window keeps its layout: the main and screen windows share localStorage, a pane window does not. */
export function workspaceLayoutStorage():
  | Pick<Storage, "getItem" | "setItem" | "removeItem">
  | undefined {
  if (typeof window === "undefined") return undefined;
  if (isPaneWindow) return readSessionStorage();
  return isScreenWindow ? screenWindowStorage(window.localStorage) : window.localStorage;
}

/** Whether another window can change this window's layout, which then reloads it from storage. */
export const sharesWorkspaceLayout = !isPaneWindow;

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

/**
 * Opens a window that shows one of the main window's screens, on another monitor when there is
 * one. The route names the screen's focused thread so the window opens without moving anything.
 */
export async function openScreenWindow(
  screenId: string,
  focusedTarget: ThreadRouteTarget | null,
  at?: { x: number; y: number },
): Promise<boolean> {
  const search = new URLSearchParams({
    [SCREEN_WINDOW_PARAM]: randomUUID(),
    [SCREEN_PARAM]: screenId,
  });
  const route = `${routeFor(focusedTarget)}?${search}`;
  const bridge = window.desktopBridge;
  if (bridge?.openPaneWindow) {
    await bridge.openPaneWindow(route, at ?? "otherDisplay");
    return true;
  }
  const opened = window.open(
    route,
    "_blank",
    at ? `popup,left=${Math.round(at.x)},top=${Math.round(at.y)}` : "popup",
  );
  if (opened === null) return false;
  opened.opener = null;
  return true;
}

/** Opens a window that shows the control board, on another monitor when there is one. */
export async function openBoardWindow(): Promise<boolean> {
  const windowId = randomUUID();
  const search = new URLSearchParams({
    [PANE_WINDOW_PARAM]: windowId,
    [BOARD_WINDOW_PARAM]: windowId,
  });
  const route = `${routeFor(null)}?${search}`;
  const bridge = window.desktopBridge;
  if (bridge?.openPaneWindow) {
    await bridge.openPaneWindow(route, "otherDisplay");
    return true;
  }
  const opened = window.open(route, "_blank", "popup");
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
  if (isSecondaryWindow || typeof BroadcastChannel === "undefined") return () => undefined;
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
