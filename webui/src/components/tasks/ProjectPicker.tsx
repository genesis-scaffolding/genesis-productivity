import { useMemo } from "react";
import { Combobox as ComboboxPrimitive } from "@base-ui/react";

import type { ProjectOut } from "@/api/types";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { splitProjectName } from "@/lib/project";

/**
 * One choice of the field: a project, or no project at all.
 *
 * The id is the project's own id. The empty id means "no project",
 * which is what the task body carries when the task is in no
 * project.
 */
interface ProjectChoice {
  /** The project's id. Empty means no project. */
  uid: string;
  /** The name the list shows. */
  name: string;
}

/**
 * The order the projects are offered in.
 *
 * The live work comes first: a task is attached to a project that
 * is running or waiting, not to one that is done. The finished and
 * the cancelled projects follow, so the list a person scrolls
 * through starts with the projects a task can still move.
 */
const STATUS_ORDER: Record<ProjectOut["status"], number> = {
  "in-progress": 0,
  "needs-action": 1,
  completed: 2,
  canceled: 3,
};

export interface ProjectPickerProps {
  /** Every project the task can be attached to. */
  projects: ProjectOut[];
  /** The project the task is in. Empty means no project. */
  value: string;
  /** The project changed. Empty means no project. */
  onChange: (projectId: string) => void;
  /** The field cannot be used. */
  disabled?: boolean;
  /** The id of the input, so the label can name it. */
  id?: string;
}

/**
 * The project field of the task form.
 *
 * The field is a combobox: the input is the filter and the list is
 * what it offers. Typing a fragment of a name narrows the list, so
 * "productivity" finds the project whose name holds it, not only
 * the ones that start with a "p".
 *
 * The list is one flat list. The projects are ordered by how live
 * they are, not by name alone, so the running work is at the top
 * and the finished work is at the bottom. There are no group
 * headers: a person reads the names, not the buckets.
 *
 * The value is the project's id, the same string the task body
 * carries, so the form and the API speak the same language.
 */
export function ProjectPicker({
  projects,
  value,
  onChange,
  disabled = false,
  id,
}: ProjectPickerProps) {
  const choices = useMemo<ProjectChoice[]>(() => {
    const sorted = [...projects].sort((one, other) => {
      const rank = STATUS_ORDER[one.status] - STATUS_ORDER[other.status];
      if (rank !== 0) return rank;
      return one.name.localeCompare(other.name, undefined, { sensitivity: "base" });
    });
    return [
      { uid: "", name: "(none)" },
      ...sorted.map((project) => ({ uid: project.uid, name: project.name })),
    ];
  }, [projects]);

  // The collection derives the selection value and the label of
  // every choice, so the field carries the project's id and shows
  // its name.
  const items = useMemo(
    () =>
      ComboboxPrimitive.createItems(choices, {
        getValue: (choice) => choice.uid,
        // The none entry has no label, so a typed query never
        // matches it. A person who types is looking for a project,
        // not for the way out of one, and the match that Enter takes
        // is the one the reader meant.
        getLabel: (choice) => (choice.uid === "" ? "" : choice.name),
      }),
    [choices],
  );

  return (
    <Combobox
      items={items}
      value={value === "" ? null : value}
      onValueChange={(next) => onChange(next ?? "")}
      disabled={disabled}
      // The first match is highlighted as soon as the reader types,
      // so that Enter takes the project the query found.
      autoHighlight
    >
      {/* The field is drawn here and not by the combobox's own
          input, so that the button says what it does: a button
          with no name is a button a screen reader cannot
          describe. The input is the filter, the chevron opens the
          list. */}
      <InputGroup className="h-9 w-full border-line bg-panel">
        <ComboboxPrimitive.Input
          id={id}
          placeholder="(none)"
          disabled={disabled}
          render={<InputGroupInput disabled={disabled} />}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            variant="ghost"
            asChild
            data-slot="input-group-button"
            className="data-pressed:bg-transparent"
            disabled={disabled}
          >
            <ComboboxTrigger aria-label="Open the project list" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <ComboboxContent>
        <ComboboxEmpty>No project matches</ComboboxEmpty>
        <ComboboxList>
          {(choice: ProjectChoice) => {
            const { prefix, label } = splitProjectName(choice.name);
            return (
              <ComboboxItem key={choice.uid} value={choice.uid} aria-label={choice.name}>
                <span className="flex min-w-0 items-center gap-1">
                  {prefix ? (
                    <span className="shrink-0 rounded-[var(--radius-sm)] bg-panel-muted px-1 text-label whitespace-nowrap text-ink-muted">
                      {prefix}
                    </span>
                  ) : null}
                  <span className="truncate">{label}</span>
                </span>
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
