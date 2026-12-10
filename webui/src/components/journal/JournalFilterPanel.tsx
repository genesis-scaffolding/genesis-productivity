import { Check } from "lucide-react";

import type { ProjectOut } from "@/api/types";
import { FilterChip } from "@/components/filters/FilterChip";
import { Checkbox } from "@/components/ui/checkbox";
import { JOURNAL_ENTRY_TYPES, journalTypeLabel } from "@/lib/journal";
import { cn } from "@/lib/utils";

export interface JournalFilterPanelProps {
  /** The types that are on. An empty list means every type. */
  types: string[];
  /** The types change. */
  onTypesChange: (types: string[]) => void;
  /** The project the entries belong to. Empty means every project. */
  project: string;
  /** The project changes. */
  onProjectChange: (project: string) => void;
  /** Every project. */
  projects: ProjectOut[];
}

/**
 * The filters of the journal list.
 *
 * The types are a multi-select: the entries of one type or of
 * several. The project is one or every project.
 */
export function JournalFilterPanel({
  types,
  onTypesChange,
  project,
  onProjectChange,
  projects,
}: JournalFilterPanelProps) {
  function toggleType(value: string) {
    onTypesChange(
      types.includes(value) ? types.filter((candidate) => candidate !== value) : [...types, value],
    );
  }

  return (
    <div className="space-y-4">
      <section className="space-y-1.5">
        <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">Type</h3>
        <ul className="space-y-0.5" data-journal-type-list="">
          {JOURNAL_ENTRY_TYPES.map((value) => (
            <li key={value}>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-2 hover:bg-panel-muted">
                <Checkbox
                  checked={types.includes(value)}
                  onCheckedChange={() => toggleType(value)}
                  aria-label={journalTypeLabel(value)}
                />
                <span className="min-w-0 truncate text-body text-ink">{journalTypeLabel(value)}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-1.5">
        <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">Project</h3>
        <ul className="max-h-48 space-y-0.5 overflow-y-auto" data-journal-project-list="">
          <li>
            <button
              type="button"
              aria-pressed={project === ""}
              className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
              onClick={() => onProjectChange("")}
            >
              <Check
                aria-hidden="true"
                className={cn("size-4 shrink-0", project === "" ? "text-brand" : "text-transparent")}
              />
              <span className="min-w-0 flex-1 truncate">Every project</span>
            </button>
          </li>
          {projects.map((entry) => (
            <li key={entry.uid}>
              <button
                type="button"
                aria-pressed={project === entry.uid}
                className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
                onClick={() => onProjectChange(entry.uid)}
              >
                <Check
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0",
                    project === entry.uid ? "text-brand" : "text-transparent",
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export interface JournalConditionsProps {
  /** The types that are on. */
  types: string[];
  /** The types change. */
  onTypesChange: (types: string[]) => void;
  /** The project the entries belong to. */
  project: string;
  /** The project changes. */
  onProjectChange: (project: string) => void;
  /** Every project. */
  projects: ProjectOut[];
}

/**
 * The chips of the active journal filters.
 *
 * Each type is a chip of its own, and the project is a chip.
 */
export function JournalConditions({
  types,
  onTypesChange,
  project,
  onProjectChange,
  projects,
}: JournalConditionsProps) {
  const chips: Array<{ id: string; label: string; remove?: () => void }> = [];

  for (const type of types) {
    chips.push({
      id: `type:${type}`,
      label: journalTypeLabel(type),
      remove: () => onTypesChange(types.filter((candidate) => candidate !== type)),
    });
  }

  if (project !== "") {
    const name = projects.find((entry) => entry.uid === project)?.name ?? project;
    chips.push({
      id: "project",
      label: `Project: ${name}`,
      remove: () => onProjectChange(""),
    });
  }

  return (
    <div className="flex items-center gap-2" data-conditions-row="">
      {chips.map((chip) => (
        <FilterChip key={chip.id} label={chip.label} onRemove={chip.remove} />
      ))}
    </div>
  );
}
