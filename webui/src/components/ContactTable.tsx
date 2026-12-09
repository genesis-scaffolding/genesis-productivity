import { Pencil, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";

import type { ContactOut } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * The table of the contacts.
 *
 * The table is the layout from `md` up; below `md` the same rows are
 * cards (`ContactCard`). The list is server-driven: the text filter
 * and the page are applied by the API, never in the browser.
 */

export interface ContactTableProps {
  /** The rows of the current page. */
  contacts: ContactOut[];
  /** The list the table came from, so the back link keeps its filters. */
  returnTo: string;
  /** The contact is edited. */
  onEdit: (contact: ContactOut) => void;
  /** The contact is deleted. */
  onDelete: (contact: ContactOut) => void;
}

/** The table of the contacts. */
export function ContactTable({ contacts, returnTo, onEdit, onDelete }: ContactTableProps) {
  return (
    <div className="hidden md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Organization</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Phone</TableHead>
            <TableHead className="w-24 text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {contacts.map((contact) => (
            <TableRow key={contact.uid}>
              <TableCell className="max-w-64">
                <Link
                  to={`/contacts/${encodeURIComponent(contact.uid)}?returnTo=${encodeURIComponent(returnTo)}`}
                  className="block truncate font-medium hover:underline"
                >
                  {contact.name}
                </Link>
                {contact.nickname ? (
                  <span className="block truncate text-label text-ink-muted">{contact.nickname}</span>
                ) : null}
              </TableCell>
              <TableCell className="max-w-48 truncate text-ink-muted">
                {contact.organization ?? "—"}
              </TableCell>
              <TableCell className="max-w-56 truncate text-ink-muted">
                {contact.emails[0] ?? "—"}
              </TableCell>
              <TableCell className="max-w-40 truncate text-ink-muted">
                {contact.phones[0] ?? "—"}
              </TableCell>
              <TableCell className="text-right">
                <div className="flex items-center justify-end gap-1">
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
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
