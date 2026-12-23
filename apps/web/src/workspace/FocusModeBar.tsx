import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { Minimize2Icon } from "lucide-react";

import { shortcutLabelForCommand } from "../keybindings";
import { NotesDrawer } from "../notes/NotesDrawer";
import { primaryServerKeybindingsAtom } from "../state/server";
import { useFocusMode } from "./focusMode";

/** Takes the top bar's place in focus mode: the way out, and the strip that drags the app window. */
export function FocusModeBar() {
  const gt = useGT();
  const toggle = useFocusMode((state) => state.toggle);
  const shortcut = shortcutLabelForCommand(
    useAtomValue(primaryServerKeybindingsAtom),
    "workspace.focusMode",
  );
  return (
    <div className="drag-region flex h-6 shrink-0 items-center bg-background pl-(--workspace-controls-left) wco:h-[max(1.5rem,var(--native-titlebar-height))] wco:pr-(--workspace-native-controls-inset)">
      <button
        type="button"
        onClick={toggle}
        className="flex h-6 shrink-0 cursor-pointer items-center gap-1.5 px-1.5 text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground"
      >
        <Minimize2Icon className="size-3.5" />
        {gt`Exit focus`}
        {shortcut ? <span className="font-mono text-2xs opacity-70">{shortcut}</span> : null}
      </button>
      <NotesDrawer />
    </div>
  );
}
