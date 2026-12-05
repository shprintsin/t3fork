import { useGT } from "gt-react";
import { CheckIcon, CopyIcon, CornerDownLeftIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { Button } from "../components/ui/button";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "../components/ui/sheet";
import { Textarea } from "../components/ui/textarea";
import { toastManager } from "../components/ui/toast";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { insertIntoActiveComposer } from "./activeComposer";
import { type Note, useNotesStore } from "./notesStore";

function NoteRow({ note }: { note: Note }) {
  const gt = useGT();
  const update = useNotesStore((state) => state.update);
  const remove = useNotesStore((state) => state.remove);
  const setOpen = useNotesStore((state) => state.setOpen);
  const { copyToClipboard, isCopied } = useCopyToClipboard({ timeout: 1200 });
  const insert = () => {
    if (insertIntoActiveComposer(note.text)) {
      setOpen(false);
      return;
    }
    toastManager.add({ type: "warning", title: gt`Open a thread to use this note` });
  };
  return (
    <li className="flex flex-col gap-1 border-b px-4 py-3">
      <Textarea
        unstyled
        aria-label={gt`Note`}
        className="w-full"
        value={note.text}
        onChange={(event) => update(note.id, event.target.value)}
        onBlur={() => {
          if (note.text.trim() === "") remove(note.id);
        }}
      />
      <div className="flex items-center justify-end gap-0.5">
        <Button size="xs" variant="ghost" onClick={insert}>
          <CornerDownLeftIcon />
          {gt`Use in prompt`}
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Copy note`}
          onClick={() => copyToClipboard(note.text, undefined)}
        >
          {isCopied ? <CheckIcon /> : <CopyIcon />}
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Delete note`}
          onClick={() => remove(note.id)}
        >
          <Trash2Icon />
        </Button>
      </div>
    </li>
  );
}

/** Notes kept on this device: prompts for later and reminders, in a drawer on the right. */
export function NotesDrawer() {
  const gt = useGT();
  const notes = useNotesStore((state) => state.notes);
  const open = useNotesStore((state) => state.open);
  const setOpen = useNotesStore((state) => state.setOpen);
  const add = useNotesStore((state) => state.add);
  const [draft, setDraft] = useState("");
  const submit = () => {
    if (draft.trim() === "") return;
    add(draft.trim());
    setDraft("");
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetPopup side="right" className="max-w-sm">
        <SheetHeader>
          <SheetTitle>{gt`Notes`}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-2 border-b px-4 pb-3">
          <Textarea
            autoFocus
            rows={3}
            aria-label={gt`New note`}
            placeholder={gt`A prompt for later, or a reminder`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                submit();
              }
            }}
          />
          <Button size="sm" className="self-end" disabled={draft.trim() === ""} onClick={submit}>
            {gt`Add note`}
          </Button>
        </div>
        {notes.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">{gt`No notes yet`}</p>
        ) : (
          <ul className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
            {notes.map((note) => (
              <NoteRow key={note.id} note={note} />
            ))}
          </ul>
        )}
      </SheetPopup>
    </Sheet>
  );
}
