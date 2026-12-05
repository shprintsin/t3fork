import { beforeEach, describe, expect, it } from "vite-plus/test";

import { useNotesStore } from "./notesStore";

describe("notes store", () => {
  beforeEach(() => useNotesStore.setState({ notes: [], open: false }));

  it("adds newest first, edits and removes notes", () => {
    const store = useNotesStore.getState();
    store.add("first");
    store.add("second");
    expect(useNotesStore.getState().notes.map((note) => note.text)).toEqual(["second", "first"]);

    const first = useNotesStore.getState().notes[1]!;
    store.update(first.id, "first, edited");
    store.remove(useNotesStore.getState().notes[0]!.id);
    expect(useNotesStore.getState().notes.map((note) => note.text)).toEqual(["first, edited"]);
  });

  it("toggles the drawer without persisting it", () => {
    useNotesStore.getState().toggle();
    expect(useNotesStore.getState().open).toBe(true);
    expect(useNotesStore.persist.getOptions().partialize?.(useNotesStore.getState())).toEqual({
      notes: [],
    });
  });
});
