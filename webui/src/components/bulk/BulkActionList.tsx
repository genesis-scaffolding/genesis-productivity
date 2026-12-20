import type { ReactNode } from "react";
import { Check, ChevronRight } from "lucide-react";

/**
 * The menu of a bulk action surface.
 *
 * Every action is a full-width row of 48 pixels: on a phone it is a
 * target a thumb can hit, and nothing of it is ever hidden behind a
 * horizontal scroller.
 *
 * The registry is data: an action is an id, a label, a hint and an
 * icon. A new bulk action is a registry entry and a payload builder
 * (ADR-050).
 */
export interface BulkActionEntry {
  /** The identity of the action. */
  id: string;
  /** The label of the row. */
  label: string;
  /** The hint under the label: what the action does. */
  hint: string;
  /** The icon of the row. */
  icon: ReactNode;
}

/**
 * One row of the action list.
 */
function ActionRow({
  label,
  hint,
  icon,
  onClick,
}: {
  label: string;
  hint: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-sm)] border border-line bg-panel px-3 py-2 text-left hover:bg-panel-muted"
      onClick={onClick}
    >
      <span className="shrink-0 text-ink-muted">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-ink">{label}</span>
        <span className="block text-label text-ink-muted">{hint}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
    </button>
  );
}

/**
 * The menu of the actions.
 *
 * The list carries the `data-bulk-action-list` attribute: the tests
 * and the screenshot harness read it.
 */
export function BulkActionList({
  actions,
  onSelect,
}: {
  actions: BulkActionEntry[];
  onSelect: (id: string) => void;
}) {
  return (
    <ul className="space-y-2" data-bulk-action-list="">
      {actions.map((entry) => (
        <li key={entry.id}>
          <ActionRow
            label={entry.label}
            hint={entry.hint}
            icon={entry.icon}
            onClick={() => onSelect(entry.id)}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * One row of a choice list: a status or a project.
 *
 * The chosen row says so: the check is the mark of the choice, and
 * the row is pressed for the screen reader.
 */
export function BulkChoiceRow({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className="flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-sm)] border border-line bg-panel px-3 py-2 text-left hover:bg-panel-muted"
      onClick={onClick}
    >
      <span className="min-w-0 flex-1 truncate text-body text-ink">{label}</span>
      {selected ? <Check aria-hidden="true" className="size-4 shrink-0 text-brand" /> : null}
    </button>
  );
}

/**
 * A list of choices: the reader picks one of them.
 *
 * The rows are full width and 48 pixels tall, like the action rows.
 */
export function BulkChoiceList({
  options,
  selectedId,
  onSelect,
}: {
  options: Array<{ id: string; label: string }>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <ul className="space-y-2">
      {options.map((option) => (
        <li key={option.id}>
          <BulkChoiceRow
            label={option.label}
            selected={selectedId === option.id}
            onClick={() => onSelect(option.id)}
          />
        </li>
      ))}
    </ul>
  );
}
