import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../components/ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
} from "../components/ui/combobox";

export interface QueuePickerRow {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
}

const SHOWN_ROWS = 50;

/** A searchable pick of one session or project; `rows` come with the likeliest first. */
export function QueuePicker({
  label,
  rows,
  value,
  onChange,
}: {
  label: string;
  rows: ReadonlyArray<QueuePickerRow>;
  value: string | null;
  onChange: (id: string) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const words = query.toLocaleLowerCase().split(/\s+/);
  const shown = open
    ? rows
        .filter((row) => {
          const text = `${row.title} ${row.detail}`.toLocaleLowerCase();
          return words.every((word) => text.includes(word));
        })
        .slice(0, SHOWN_ROWS)
    : [];
  const ids = shown.map((row) => row.id);
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };
  return (
    <Combobox
      items={ids}
      filteredItems={ids}
      filter={null}
      autoHighlight
      open={open}
      onOpenChange={changeOpen}
      value={value}
      onValueChange={(id) => {
        if (id !== null) onChange(id);
        changeOpen(false);
      }}
    >
      <ComboboxTrigger
        aria-label={label}
        render={<Button variant="outline" size="xs" />}
        className="min-w-0 flex-1 justify-between"
      >
        <span className="min-w-0 flex-1 truncate text-left" dir="auto">
          {rows.find((row) => row.id === value)?.title ?? label}
        </span>
        <ChevronDownIcon />
      </ComboboxTrigger>
      <ComboboxPopup className="w-80">
        <ComboboxSearchInput
          placeholder={gt`Search`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ComboboxEmpty>{gt`Nothing found`}</ComboboxEmpty>
        <ComboboxList scrollAreaClassName="max-h-72">
          {shown.map((row, index) => (
            <ComboboxItem key={row.id} index={index} value={row.id}>
              <span className="min-w-0 flex-1 truncate" dir="auto">
                {row.title}
              </span>
              <span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground">
                {row.detail}
              </span>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
