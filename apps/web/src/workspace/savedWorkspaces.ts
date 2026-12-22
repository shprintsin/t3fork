import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import { randomUUID } from "../lib/utils";
import { isLayout } from "./layoutGuards";
import {
  compactScreen,
  copyLayout,
  createLayout,
  listPanes,
  type WorkspaceLayout,
} from "./workspaceLayout";
import { useSingleWindow, useWorkspaceLayoutStore } from "./workspaceLayoutStore";

export interface SavedWorkspace {
  readonly id: string;
  /** Empty for screens that were left without a name. */
  readonly name: string;
  /** Out of date while the workspace is current: its screens are the ones on show. */
  readonly layout: WorkspaceLayout;
}

export interface SavedWorkspaces {
  readonly workspaces: readonly SavedWorkspace[];
  readonly currentId: string | null;
}

interface WorkspaceChange {
  readonly saved: SavedWorkspaces;
  /** The screens to show next. */
  readonly layout: WorkspaceLayout;
}

/** Saves the screens on show; ones without a name get an entry of their own, so none are lost. */
function saveShown(
  saved: SavedWorkspaces,
  shown: WorkspaceLayout,
  newId: () => string,
): readonly SavedWorkspace[] {
  if (saved.currentId !== null) {
    return saved.workspaces.map((workspace) =>
      workspace.id === saved.currentId ? { ...workspace, layout: shown } : workspace,
    );
  }
  const blank = shown.tabs.every((tab) => listPanes(tab.root).every((pane) => !pane.target));
  return blank ? saved.workspaces : [...saved.workspaces, { id: newId(), name: "", layout: shown }];
}

export function switchedTo(
  saved: SavedWorkspaces,
  shown: WorkspaceLayout,
  id: string,
  newId: () => string,
): WorkspaceChange | null {
  const next = saved.workspaces.find((workspace) => workspace.id === id);
  if (!next || id === saved.currentId) return null;
  return {
    saved: { workspaces: saveShown(saved, shown, newId), currentId: id },
    layout: { ...next.layout, tabs: next.layout.tabs.map(compactScreen) },
  };
}

/** Screens without a name take it; otherwise a new workspace starts empty or as a copy. */
export function withWorkspace(
  saved: SavedWorkspaces,
  shown: WorkspaceLayout,
  name: string,
  start: "empty" | "copy",
  newId: () => string,
): WorkspaceChange {
  const id = newId();
  if (saved.currentId === null) {
    return {
      saved: { workspaces: [...saved.workspaces, { id, name, layout: shown }], currentId: id },
      layout: shown,
    };
  }
  const layout = start === "copy" ? copyLayout(shown, newId) : createLayout(newId);
  return {
    saved: {
      workspaces: [...saveShown(saved, shown, newId), { id, name, layout }],
      currentId: id,
    },
    layout,
  };
}

function isWorkspace(value: unknown): value is SavedWorkspace {
  const workspace = value as SavedWorkspace | null;
  return (
    typeof workspace?.id === "string" &&
    typeof workspace.name === "string" &&
    isLayout(workspace.layout)
  );
}

const STORAGE_KEY = "t3fork:saved-workspaces:v1";

export const useSavedWorkspaces = create<SavedWorkspaces>()(
  persist((): SavedWorkspaces => ({ workspaces: [], currentId: null }), {
    name: STORAGE_KEY,
    storage: createJSONStorage(() =>
      resolveStorage(typeof window === "undefined" ? null : window.localStorage),
    ),
    version: 1,
    merge: (persisted, current) => {
      const saved = persisted as Partial<SavedWorkspaces> | undefined;
      if (!Array.isArray(saved?.workspaces)) return current;
      const workspaces = saved.workspaces.filter(isWorkspace);
      const known = workspaces.some((workspace) => workspace.id === saved.currentId);
      return { workspaces, currentId: known ? saved.currentId! : null };
    },
  }),
);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY || event.storageArea !== window.localStorage) return;
    void useSavedWorkspaces.persist.rehydrate();
  });
}

function shownLayout(): WorkspaceLayout {
  const { tabs, activeTabId } = useWorkspaceLayoutStore.getState();
  return { tabs, activeTabId };
}

function show({ saved, layout }: WorkspaceChange) {
  useSavedWorkspaces.setState(saved);
  const single = useSingleWindow.getState();
  if (single.enabled) single.toggle();
  useWorkspaceLayoutStore.getState().loadLayout(layout);
}

export function switchWorkspace(id: string) {
  const change = switchedTo(useSavedWorkspaces.getState(), shownLayout(), id, randomUUID);
  if (change !== null) show(change);
}

export function nameShownScreens(name: string) {
  const saved = useSavedWorkspaces.getState();
  if (saved.currentId !== null) return;
  useSavedWorkspaces.setState(withWorkspace(saved, shownLayout(), name, "copy", randomUUID).saved);
}

export function addWorkspace(name: string, start: "empty" | "copy") {
  show(withWorkspace(useSavedWorkspaces.getState(), shownLayout(), name, start, randomUUID));
}

export function renameWorkspace(id: string, name: string) {
  useSavedWorkspaces.setState((state) => ({
    workspaces: state.workspaces.map((workspace) =>
      workspace.id === id ? { ...workspace, name } : workspace,
    ),
  }));
}

/** The current workspace's screens stay open, without a name. */
export function deleteWorkspace(id: string) {
  useSavedWorkspaces.setState((state) => ({
    workspaces: state.workspaces.filter((workspace) => workspace.id !== id),
    currentId: state.currentId === id ? null : state.currentId,
  }));
}
