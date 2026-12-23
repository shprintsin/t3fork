import { create } from "zustand";

import { useWorkspaceLayoutStore } from "./workspaceLayoutStore";

/** The focused window alone fills the app. Not saved, so a reload always brings the app back. */
export const useFocusMode = create<{ enabled: boolean; toggle: () => void }>()((set) => ({
  enabled: false,
  toggle: () => {
    useWorkspaceLayoutStore.getState().setOverview(false);
    set((state) => ({ enabled: !state.enabled }));
  },
}));
