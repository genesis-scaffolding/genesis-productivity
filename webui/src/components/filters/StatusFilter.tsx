import { Check } from "lucide-react";

import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

/**
 * One status of a list, and its name.
 */
export interface StatusOption {
  /** The status's value. */
  value: string;
  /** The status's name, for the reader. */
  label: string;
}

export interface StatusFilterPanelProps {
  /** The statuses the list can be filtered by. */
  options: Array<StatusOption>;
  /** The status that is on. Empty means every status. */
  value: string;
  /** The status changes. Empty means every status. */
  onChange: (value: string) => void;
  /** The name of the "every status" row. */
  everyLabel?: string;
}

/**
 * The status filter of a list.
 *
 * The list shows one status or every status, so the panel is a list
 * of the statuses with the one that is on marked.
 */
export function StatusFilterPanel({
  options,
  value,
  onChange,
  everyLabel = "Every status",
}: StatusFilterPanelProps) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">Status</h3>
      <ul className="space-y-0.5" data-status-list="">
        <li>
          <button
            type="button"
            aria-pressed={value === ""}
            className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
            onClick={() => onChange("")}
          >
            <Check
              aria-hidden="true"
              className={cn("size-4 shrink-0", value === "" ? "text-brand" : "text-transparent")}
            />
            <span className="min-w-0 flex-1 truncate">{everyLabel}</span>
          </button>
        </li>
        {options.map((option) => (
          <li key={option.value}>
            <button
              type="button"
              aria-pressed={value === option.value}
              className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
              onClick={() => onChange(option.value)}
            >
              <Check
                aria-hidden="true"
                className={cn(
                  "size-4 shrink-0",
                  value === option.value ? "text-brand" : "text-transparent",
                )}
              />
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface StatusFilterListProps {
  /** The statuses the list can be filtered by. */
  options: Array<StatusOption>;
  /**
   * The selected statuses.
   *
   * An empty list means every status: the filter is off, and the
   * list shows everything the list can show.
   */
  value: string[];
  /**
   * The selection changes.
   *
   * Ticking a status adds it, unticking it takes it away. An empty
   * selection means every status.
   */
  onChange: (next: string[]) => void;
}

/**
 * The status filter of a list, as a multi-select.
 *
 * Every status is a checkbox: ticking one adds it to the selection,
 * unticking it takes it away, and the selection can hold several
 * statuses at once. An empty selection means every status: the filter
 * is off, and the list shows everything it can show.
 */
export function StatusFilterList({ options, value, onChange }: StatusFilterListProps) {
  function toggle(option: string) {
    const next = value.includes(option)
      ? value.filter((candidate) => candidate !== option)
      : [...value, option];
    onChange(next);
  }

  return (
    <ul className="space-y-0.5" data-filter-status-list="">
      {options.map((option) => (
        <li key={option.value}>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-2 hover:bg-panel-muted">
            <Checkbox
              checked={value.includes(option.value)}
              onCheckedChange={() => toggle(option.value)}
              aria-label={option.label}
            />
            <span className="min-w-0 truncate text-body text-ink">{option.label}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
