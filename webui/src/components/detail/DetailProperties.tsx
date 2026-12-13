import type { ReactNode } from "react";

/**
 * One fact of an entity.
 *
 * A fact with nothing to say is not a fact: the panel draws no row
 * for it. An em dash is not a value, and a panel of em dashes is the
 * noise the detail page is being restructured to remove.
 */
export interface DetailProperty {
  /** The identity of the fact. */
  id: string;
  /** The label of the fact. */
  label: string;
  /** The value of the fact. Absent means there is nothing to say. */
  value?: ReactNode | null;
}

export interface DetailPropertiesProps {
  /** The facts of the entity. */
  properties: DetailProperty[];
}

/**
 * Whether a value says anything.
 *
 * An absent value, an empty string and a `false` say nothing. A
 * number, a zero included, says something.
 */
function hasValue(value: ReactNode | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (typeof value === "boolean") return value;
  return true;
}

/**
 * The properties panel: the facts of an entity, one row each.
 *
 * One bordered card, one row per fact: the label on the left and
 * the value on the right. On a phone the label sits above the value,
 * because there is no room for two columns; from `sm` up they sit
 * side by side.
 *
 * The value wraps and never widens the panel: a long address or a
 * long note is broken, not pushed out of the page.
 */
export function DetailProperties({ properties }: DetailPropertiesProps) {
  const rows = properties.filter((property) => hasValue(property.value));

  if (rows.length === 0) return null;

  return (
    <div className="overflow-hidden rounded-[var(--radius)] border border-line bg-panel">
      <dl className="divide-y divide-line">
        {rows.map((property) => (
          <div
            key={property.id}
            className="flex flex-col gap-0.5 px-3 py-2.5 sm:flex-row sm:items-baseline sm:gap-6 sm:px-4"
          >
            <dt className="shrink-0 text-label font-semibold tracking-wide text-ink-muted uppercase sm:w-40">
              {property.label}
            </dt>
            <dd className="min-w-0 flex-1 text-body break-words text-ink">{property.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
