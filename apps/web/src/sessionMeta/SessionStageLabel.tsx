import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { StickyNoteIcon } from "lucide-react";
import { useGT, useMessages } from "gt-react";

import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { cn } from "../lib/utils";
import { textDirection } from "../textDirection";
import { SESSION_STAGES, useSessionMeta } from "./sessionMetaStore";

export function SessionStageLabel({ shell }: { shell: EnvironmentThreadShell }) {
  const gt = useGT();
  const m = useMessages();
  const { stage, note } = useSessionMeta(scopeThreadRef(shell.environmentId, shell.id));
  const progress = shell.source.taskProgress ?? null;
  if (stage === null && progress === null && note === "") return null;
  return (
    <div className="flex min-w-0 flex-col gap-0.5 font-mono text-2xs text-muted-foreground">
      <div className="flex min-w-0 items-center gap-1.5">
        {stage !== null ? (
          <span
            className={cn(
              "shrink-0 border border-border px-1 text-foreground",
              stage === "blocked" && "border-warning text-warning",
            )}
          >
            {m(SESSION_STAGES[stage])}
          </span>
        ) : null}
        {progress !== null ? (
          <>
            <span className="shrink-0 tabular-nums">
              {progress.completed}/{progress.total}
            </span>
            {progress.current !== null ? (
              <>
                <span aria-hidden>·</span>
                <SharedTooltipTrigger
                  label={progress.current}
                  render={
                    <span className="min-w-0 truncate" dir={textDirection(progress.current)}>
                      {progress.current}
                    </span>
                  }
                />
              </>
            ) : null}
          </>
        ) : null}
        {note !== "" ? (
          <SharedTooltipTrigger
            label={
              <span className="line-clamp-6 whitespace-pre-wrap" dir={textDirection(note)}>
                {note}
              </span>
            }
            render={
              <span role="img" aria-label={gt`Note`} className="ml-auto shrink-0">
                <StickyNoteIcon aria-hidden className="size-3" />
              </span>
            }
          />
        ) : null}
      </div>
      {progress !== null ? (
        <div aria-hidden className="h-0.5 w-full bg-border">
          <div
            className="h-full bg-primary"
            style={{ width: `${(100 * progress.completed) / progress.total}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}

/** The note's first line, for the session's hover card. */
export function SessionNoteLine({ threadRef }: { threadRef: ScopedThreadRef }) {
  const { note } = useSessionMeta(threadRef);
  if (note === "") return null;
  const line = note.trim().split("\n", 1)[0]!;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <StickyNoteIcon aria-hidden className="size-3 shrink-0 stroke-muted-foreground" />
      <div className="min-w-0 truncate text-foreground/75" dir={textDirection(line)}>
        {line}
      </div>
    </div>
  );
}
