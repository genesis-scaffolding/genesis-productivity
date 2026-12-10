import { Check } from "lucide-react";

import { FilterChip } from "@/components/filters/FilterChip";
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

export interface StatusFilterChipProps {
  /** The statuses the list can be filtered by. */
  options: Array<StatusOption>;
  /** The status that is on. Empty means every status. */
  value: string;
  /** The status changes. */
  onChange: (value: string) => void;
}

/**
 * The chip of the active status.
 *
 * It says which status is on and takes it off when it is tapped.
 */
export function StatusFilterChip({ options, value, onChange }: StatusFilterChipProps) {
  const option = options.find((candidate) => candidate.value === value);
  if (!option) return null;
  return (
    <FilterChip label={`Status: ${option.label}`} onRemove={() => onChange("")} />
  );
}
