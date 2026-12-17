import { useMemo, useState, type ReactNode } from "react";
import { Pencil, Trash2 } from "lucide-react";

import { ApiError } from "@/api/client";
import { useDeleteContact } from "@/api/mutations";
import type { ContactOut } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ContactFormDialog } from "@/components/ContactFormDialog";
import { ListTable } from "@/components/table/ListTable";
import { rowActionsColumn } from "@/components/table/row-actions";
import type { SortSpec } from "@/lib/query-params";
import type { ViewChoice } from "@/lib/view-mode";
import { useToast } from "@/providers/toast-provider";
import { buildContactColumns } from "./contact-columns";

export interface ContactsTableProps {
  /** The rows of the current page. */
  rows: ContactOut[];
  /** The rows are loading. */
  loading?: boolean;
  /**
   * The number of rows that match the filters.
   *
   * Undefined means the count is not known yet (ADR-046).
   */
  total: number | undefined;
  /** The page number (1-based). */
  page: number;
  /** The page size. */
  pageSize: number;
  /** The page change. */
  onPageChange: (page: number) => void;
  /** The server-driven sort. */
  sort: SortSpec[];
  /** The sort change. */
  onSortChange: (sort: SortSpec[]) => void;
  /**
   * The way the list is drawn.
   *
   * `auto` lets the room decide: a table when the table has the room
   * for its columns, cards when it does not.
   */
  view?: ViewChoice;
  /** The reader chooses the way the list is drawn. */
  onViewChange?: (choice: ViewChoice) => void;
  /** The column the rows are grouped by. */
  groupBy?: string | null;
  /** The group-by changes. */
  onGroupByChange?: (columnId: string | null) => void;
  /** The state of a list with no rows. */
  emptyState?: ReactNode;
  /** The list's caption, for the screen reader. */
  caption?: string;
  /** Where the contact's own page is. */
  openHref: (contact: ContactOut) => string;
  /** The search. */
  search?: { value: string; onCommit: (value: string) => void; placeholder?: string };
}

/**
 * The contacts table.
 *
 * It knows the contact columns and the contact's own page. It knows
 * nothing about the page it is on: it takes rows, the sort and the
 * page as props.
 */
export function ContactsTable({
  rows,
  loading = false,
  total,
  page,
  pageSize,
  onPageChange,
  sort,
  onSortChange,
  view = "auto",
  onViewChange,
  groupBy,
  onGroupByChange,
  emptyState,
  caption,
  openHref,
  search,
}: ContactsTableProps) {
  const deleteContact = useDeleteContact();
  const toast = useToast();

  const [editing, setEditing] = useState<ContactOut | null>(null);
  const [deleting, setDeleting] = useState<ContactOut | null>(null);

  const columns = useMemo(() => {
    const contactColumns = buildContactColumns({ openHref });
    return [
      ...contactColumns,
      rowActionsColumn<ContactOut>({
        label: (contact) => contact.name,
        actions: (contact) => [
          {
            label: "Open",
            href: openHref(contact),
          },
          {
            label: "Edit",
            icon: <Pencil aria-hidden="true" className="size-4" />,
            onSelect: () => setEditing(contact),
          },
          {
            label: "Delete",
            icon: <Trash2 aria-hidden="true" className="size-4" />,
            danger: true,
            separatorBefore: true,
            onSelect: () => setDeleting(contact),
          },
        ],
      }),
    ];
  }, [openHref]);

  return (
    <>
      <ListTable<ContactOut>
        columns={columns}
        rows={rows}
        getRowId={(contact) => contact.uid}
        // The selection's label is the contact's name: "Select
        // c-3fbhal" tells nobody which contact.
        getRowLabel={(contact) => contact.name}
        // The card carries the contact's note: it is what makes the
        // card a card.
        cardDescription={(contact) => contact.note ?? ""}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        loading={loading}
        caption={caption}
        emptyState={emptyState ?? "No contacts to show."}
        controls={{
          search: search
            ? { id: "contacts-search", value: search.value, onCommit: search.onCommit, placeholder: search.placeholder }
            : undefined,
          sort: { levels: sort, onChange: onSortChange },
          viewing: {
            view: { choice: view, onChange: onViewChange },
            group: onGroupByChange ? { value: groupBy ?? null, onChange: onGroupByChange } : undefined,
          },
        }}
      />

      <ContactFormDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        contact={editing}
      />

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete "${deleting?.name ?? ""}"?`}
        description="The contact is deleted. This cannot be undone."
        confirmLabel="Delete"
        busy={deleteContact.isPending}
        onConfirm={() => {
          const contact = deleting;
          if (!contact) return;
          deleteContact.mutate(contact.uid, {
            onSuccess: () => {
              toast.push(`Deleted: ${contact.name}`, "success");
              setDeleting(null);
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </>
  );
}
