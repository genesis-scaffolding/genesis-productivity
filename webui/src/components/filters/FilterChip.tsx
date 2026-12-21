import { X } from "lucide-react";

/**
 * One chip of an active condition.
 */
export interface ConditionChip {
  /** The chip's identity. */
  id: string;
  /** What the chip says. */
  label: string;
  /** The chip is tapped. Absent means the chip is read only. */
  remove?: () => void;
}

/**
 * The chip of an active condition.
 *
 * The chip says what is applied and removes it when it is tapped. A
 * chip without a removal is a condition the caller fixed: it is read
 * only, because the caller owns it.
 */
export function FilterChip({
  label,
  onRemove,
}: {
  /** What the chip says. */
  label: string;
  /** The chip is tapped. Absent means the chip is read only. */
  onRemove?: () => void;
}) {
  return (
    <span
      data-filter-chip=""
      className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-panel-muted py-1 pr-1 pl-2.5 text-label text-ink"
    >
      <span className="min-w-0 truncate">{label}</span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove the filter ${label}`}
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-panel hover:text-ink"
          onClick={onRemove}
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </span>
  );
}

/**
 * The row of the active conditions.
 *
 * The chips are the reader's evidence that the list is filtered, and
 * each one takes its own filter off.
 */
export function ConditionRow({ chips }: { chips: Array<ConditionChip> }) {
  return (
    <div className="flex items-center gap-2" data-conditions-row="">
      {chips.map((chip) => (
        <FilterChip key={chip.id} label={chip.label} onRemove={chip.remove} />
      ))}
    </div>
  );
}
