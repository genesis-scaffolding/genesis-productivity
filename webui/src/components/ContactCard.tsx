import { Pencil, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";

import type { ContactOut } from "@/api/types";
import { Button } from "@/components/ui/button";

/**
 * One contact, as a card.
 *
 * The card is the phone layout of a contact row: below `md` the table
 * becomes a card per row, and the card carries the same fields as the
 * columns of the table.
 */

export interface ContactCardProps {
  /** The contact. */
  contact: ContactOut;
  /** The list the card came from, so the back link keeps its filters. */
  returnTo: string;
  /** The contact is edited. */
  onEdit: (contact: ContactOut) => void;
  /** The contact is deleted. */
  onDelete: (contact: ContactOut) => void;
}

/** One contact, as a card. */
export function ContactCard({ contact, returnTo, onEdit, onDelete }: ContactCardProps) {
  const email = contact.emails[0];
  const phone = contact.phones[0];

  return (
    <article className="rounded-[var(--radius)] border border-line bg-panel p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="truncate font-medium text-ink">
            <Link
              to={`/contacts/${encodeURIComponent(contact.uid)}?returnTo=${encodeURIComponent(returnTo)}`}
              className="hover:underline"
            >
              {contact.name}
            </Link>
          </p>
          {contact.organization ? (
            <p className="truncate text-body text-ink-muted">{contact.organization}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${contact.name}`}
            onClick={() => onEdit(contact)}
          >
            <Pencil aria-hidden="true" className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${contact.name}`}
            onClick={() => onDelete(contact)}
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </div>

      <dl className="mt-2 space-y-0.5 text-body text-ink-muted">
        {email ? (
          <div className="flex gap-2">
            <dt className="shrink-0">Email</dt>
            <dd className="min-w-0 truncate">{email}</dd>
          </div>
        ) : null}
        {phone ? (
          <div className="flex gap-2">
            <dt className="shrink-0">Phone</dt>
            <dd className="min-w-0 truncate">{phone}</dd>
          </div>
        ) : null}
        {contact.nickname ? (
          <div className="flex gap-2">
            <dt className="shrink-0">Nickname</dt>
            <dd className="min-w-0 truncate">{contact.nickname}</dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
}
