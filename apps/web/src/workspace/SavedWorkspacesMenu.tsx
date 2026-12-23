import { useGT } from "gt-react";
import { CheckIcon, LayersIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { create } from "zustand";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { ensureLocalApi } from "../localApi";
import { cn } from "../lib/utils";
import { useFocusMode } from "./focusMode";
import {
  addWorkspace,
  deleteWorkspace,
  nameShownScreens,
  renameWorkspace,
  switchWorkspace,
  useSavedWorkspaces,
} from "./savedWorkspaces";
import { isSecondaryWindow } from "./workspaceWindows";

const useMenu = create<{ open: boolean }>()(() => ({ open: false }));

/** Opens the menu from a command. Focus mode hides the bar it hangs from, so it ends first. */
export function openSavedWorkspacesMenu() {
  const focusMode = useFocusMode.getState();
  if (focusMode.enabled) focusMode.toggle();
  useMenu.setState({ open: true });
}

/** The saved workspaces with a way to open each; none in a window that shows the main one's screens. */
export function useSavedWorkspaceList() {
  const gt = useGT();
  const { workspaces, currentId } = useSavedWorkspaces();
  if (isSecondaryWindow) return [];
  return workspaces.map(({ id, name }) => ({
    id,
    name: name || gt`Unnamed`,
    current: id === currentId,
    open: () => switchWorkspace(id),
  }));
}

function NameForm({
  label,
  initialName = "",
  onSubmit,
  children,
}: {
  label: string;
  initialName?: string;
  onSubmit: (name: string) => void;
  children: (name: string) => ReactNode;
}) {
  const [text, setText] = useState(initialName);
  const name = text.trim();
  return (
    <form
      className="flex flex-col gap-1.5 px-3 py-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (name !== "") onSubmit(name);
      }}
    >
      <Input
        size="compact"
        dir="auto"
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex gap-1.5">{children(name)}</div>
    </form>
  );
}

function MenuContent({ close }: { close: () => void }) {
  const gt = useGT();
  const list = useSavedWorkspaceList();
  const named = list.some((workspace) => workspace.current);
  const [renaming, setRenaming] = useState<string | null>(null);
  const confirmDelete = async (id: string, name: string, current: boolean) => {
    close();
    const confirmed = await ensureLocalApi().dialogs.confirm(
      [
        gt`Delete workspace "${{ name }}"?`,
        current ? gt`Its screens stay open.` : gt`Its sessions are kept.`,
      ].join("\n"),
      { variant: "destructive" },
    );
    if (confirmed) deleteWorkspace(id);
  };
  const createFrom = (start: "empty" | "copy") => (name: string) => {
    addWorkspace(name, start);
    close();
  };
  return (
    <>
      {list.length > 0 ? (
        <ul className="border-b py-1">
          {list.map(({ id, name, current, open }) =>
            renaming === id ? (
              <li key={id}>
                <NameForm
                  label={gt`Workspace name`}
                  initialName={name}
                  onSubmit={(next) => {
                    renameWorkspace(id, next);
                    setRenaming(null);
                  }}
                >
                  {(next) => (
                    <Button type="submit" size="xs" disabled={next === ""}>
                      {gt`Rename`}
                    </Button>
                  )}
                </NameForm>
              </li>
            ) : (
              <li key={id} className="flex items-center pr-1.5 hover:bg-accent/60">
                <button
                  type="button"
                  aria-current={current || undefined}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 pl-3 text-xs"
                  onClick={() => {
                    open();
                    close();
                  }}
                >
                  <CheckIcon className={cn("size-3.5 shrink-0", !current && "invisible")} />
                  <span dir="auto" className="truncate">
                    {name}
                  </span>
                </button>
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`Rename ${{ name }}`}
                  onClick={() => setRenaming(id)}
                >
                  <PencilIcon />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`Delete ${{ name }}`}
                  onClick={() => void confirmDelete(id, name, current)}
                >
                  <Trash2Icon />
                </Button>
              </li>
            ),
          )}
        </ul>
      ) : null}
      {named ? (
        <NameForm label={gt`New workspace`} onSubmit={createFrom("empty")}>
          {(name) => (
            <>
              <Button type="submit" size="xs" disabled={name === ""}>
                {gt`Start empty`}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={name === ""}
                onClick={() => createFrom("copy")(name)}
              >
                {gt`Copy these screens`}
              </Button>
            </>
          )}
        </NameForm>
      ) : (
        <NameForm
          label={gt`Name for these screens`}
          onSubmit={(name) => {
            nameShownScreens(name);
            close();
          }}
        >
          {(name) => (
            <Button type="submit" size="xs" disabled={name === ""}>
              {gt`Save workspace`}
            </Button>
          )}
        </NameForm>
      )}
    </>
  );
}

/** Named sets of screens, in the top bar: which one is on show, and the others to switch to. */
export function SavedWorkspacesMenu() {
  const gt = useGT();
  const open = useMenu((state) => state.open);
  const current = useSavedWorkspaceList().find((workspace) => workspace.current);
  const setOpen = (next: boolean) => useMenu.setState({ open: next });
  if (isSecondaryWindow) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        {...(current ? { "aria-label": gt`Workspace: ${{ name: current.name }}` } : {})}
        render={
          <button
            type="button"
            className="flex h-6 shrink-0 cursor-pointer items-center gap-1.5 px-1.5 text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground data-popup-open:text-foreground [-webkit-app-region:no-drag]"
          />
        }
      >
        <LayersIcon className="size-3.5" />
        <span dir="auto" className="max-w-40 truncate">
          {current?.name ?? gt`Workspaces`}
        </span>
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="start" width="sm" padding="none">
        <MenuContent close={() => setOpen(false)} />
      </PopoverPopup>
    </Popover>
  );
}
