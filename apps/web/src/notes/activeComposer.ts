import { useEffect } from "react";

import type { ComposerHandleRef } from "../composerHandleContext";

let activeComposer: ComposerHandleRef | null = null;

/** Marks the composer that notes insert into: the focused pane's. */
export function useActiveComposer(composerRef: ComposerHandleRef, active: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the focused pane's composer to the notes drawer, which lives outside the pane tree
  useEffect(() => {
    if (!active) return;
    activeComposer = composerRef;
    return () => {
      if (activeComposer === composerRef) activeComposer = null;
    };
  }, [active, composerRef]);
}

export function insertIntoActiveComposer(text: string): boolean {
  return activeComposer?.current?.insertTextAtEnd(text, { ensureLeadingBoundary: true }) ?? false;
}
