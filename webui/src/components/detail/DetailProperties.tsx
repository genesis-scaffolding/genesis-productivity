import { Fragment, type ReactNode } from "react";

/**
 * One fact of an entity.
 *
 * A fact with nothing to say is not a fact: the list draws no row
 * for it. An em dash is not a value, and a list of em dashes is the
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
 * The rows of a list of facts.
 *
 * The label on the left, the value on the right, the labels in a
 * column so the values line up. The list is a table without the
 * table's chrome: no border, no rule between the rows, no background.
 *
 * The properties of an entity are this list, and so is a section
 * that holds a list of facts (the name parts of a contact, the ways
 * to reach it).
 */
export function DetailRowList({ rows }: { rows: DetailProperty[] }) {
  return (
    <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-x-6">
      {rows.map((row) => (
        <Fragment key={row.id}>
          <dt className="text-label text-ink-muted">{row.label}</dt>
          <dd className="min-w-0 text-body break-words text-ink">{row.value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/**
 * The properties of an entity: a quiet list of label and value.
 *
 * There is no box around it and no rule between the rows. The facts
 * are read, not scanned, and a border around them is the noise the
 * detail page is being restructured to remove.
 *
 * A fact with nothing to say is not drawn.
 */
export function DetailProperties({ properties }: DetailPropertiesProps) {
  const rows = properties.filter((property) => hasValue(property.value));

  if (rows.length === 0) return null;

  return <DetailRowList rows={rows} />;
}
