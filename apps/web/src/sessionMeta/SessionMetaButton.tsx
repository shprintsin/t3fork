import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import { StickyNoteIcon } from "lucide-react";
import type { DragEvent, SyntheticEvent } from "react";

import { Button } from "../components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../components/ui/popover";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { Textarea } from "../components/ui/textarea";
import { textDirection } from "../textDirection";
import {
  SESSION_STAGES,
  type SessionStage,
  useSessionMeta,
  useSessionMetaStore,
} from "./sessionMetaStore";

const stop = (event: SyntheticEvent) => event.stopPropagation();
const cancelDrag = (event: DragEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

export function SessionMetaButton({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const m = useMessages();
  const { stage, note } = useSessionMeta(threadRef);
  const setStage = useSessionMetaStore((state) => state.setStage);
  const setNote = useSessionMetaStore((state) => state.setNote);
  const label = gt`Stage and note`;
  const isSet = stage !== null || note !== "";
  return (
    // React events bubble out of the popup, so a header or card around this would act on them.
    // The nearest draggable element is the one a drag moves, so this one shields its ancestors.
    <span
      role="presentation"
      className="inline-flex shrink-0"
      draggable
      onDragStart={cancelDrag}
      onPointerDown={stop}
      onClick={stop}
      onDoubleClick={stop}
    >
      <Popover>
        <SharedTooltipTrigger
          label={stage === null ? label : `${label}: ${m(SESSION_STAGES[stage])}`}
          side="bottom"
          render={
            <PopoverTrigger
              render={
                <Button
                  variant={isSet ? "ghost" : "ghost-muted"}
                  size="icon-xs"
                  aria-label={label}
                />
              }
            />
          }
        >
          <StickyNoteIcon />
        </SharedTooltipTrigger>
        <PopoverPopup side="bottom" align="end" width="md" padding="compact">
          <div className="flex flex-col gap-2">
            <PopoverTitle>{label}</PopoverTitle>
            <div className="flex flex-wrap gap-0.5" role="group" aria-label={gt`Stage`}>
              <Button
                size="xs"
                variant={stage === null ? "secondary" : "ghost-muted"}
                aria-pressed={stage === null}
                onClick={() => setStage(threadRef, null)}
              >
                {gt`None`}
              </Button>
              {(Object.keys(SESSION_STAGES) as SessionStage[]).map((option) => (
                <Button
                  key={option}
                  size="xs"
                  variant={stage === option ? "secondary" : "ghost-muted"}
                  aria-pressed={stage === option}
                  onClick={() => setStage(threadRef, option)}
                >
                  {m(SESSION_STAGES[option])}
                </Button>
              ))}
            </div>
            <Textarea
              rows={4}
              size="sm"
              aria-label={gt`Note`}
              placeholder={gt`Note`}
              dir={textDirection(note)}
              value={note}
              onChange={(event) => setNote(threadRef, event.target.value)}
              onKeyDown={(event) => {
                const shortcut = event.ctrlKey || event.metaKey || event.altKey;
                if (!shortcut && event.key !== "Escape") event.stopPropagation();
              }}
            />
          </div>
        </PopoverPopup>
      </Popover>
    </span>
  );
}
