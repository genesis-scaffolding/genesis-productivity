import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";

import { ApiError } from "@/api/client";
import { useDeleteContact } from "@/api/mutations";
import type { ContactOut } from "@/api/types";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ContactFormDialog } from "@/components/ContactFormDialog";
import { EntityDetail } from "@/components/detail/EntityDetail";
import type { DetailProperty } from "@/components/detail/DetailProperties";
import type { DetailSection } from "@/components/detail/DetailSection";
import { Button } from "@/components/ui/button";
import { useToast } from "@/providers/toast-provider";
import { formatLongDate } from "@/lib/calendar";
import { formatDateTime } from "@/lib/format";

export interface ContactDetailPanelProps {
  /** The contact. */
  contact: ContactOut;
  /** Where the way back goes: the list the reader came from. */
  backTo: string;
  /** The contact is being edited. The mode lives in the URL. */
  editing: boolean;
  /** The edit mode changed. */
  onEditingChange: (editing: boolean) => void;
  /** The contact was deleted. */
  onDeleted?: () => void;
}

/**
 * One row of a section: a quiet label and the value beside it.
 *
 * The same shape as a row of the properties panel, without the
 * card around it: the name parts and the contact's details are
 * sections, and a section has no panel of its own.
 */
function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-6">
      <dt className="shrink-0 text-label font-semibold tracking-wide text-ink-muted uppercase sm:w-40">
        {label}
      </dt>
      <dd className="min-w-0 flex-1 text-body break-words text-ink">{value}</dd>
    </div>
  );
}

/**
 * One group of values: a quiet label and the values under it.
 *
 * A group with no values is not a group, so it is not drawn.
 */
function ValueGroup({ label, values }: { label: string; values: string[] }) {
  if (values.length === 0) return null;
  return (
    <div className="space-y-0.5">
      <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">{label}</p>
      <ul className="space-y-0.5">
        {values.map((value) => (
          <li key={value} className="text-body break-words text-ink">
            {value}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The body of the contact detail.
 *
 * The panel owns the contact's own meaning: which facts it has, which
 * sections it carries and what its own controls do (the edit form,
 * the delete confirmation). The route owns the URL, including the
 * linkable edit mode.
 *
 * A contact has a lot of fields and most of them are empty. The
 * empty ones are not drawn: the page says what the contact has, and
 * the name parts and the ways to reach the contact have their own
 * sections.
 */
export function ContactDetailPanel({
  contact,
  backTo,
  editing,
  onEditingChange,
  onDeleted,
}: ContactDetailPanelProps) {
  const deleteContact = useDeleteContact();
  const toast = useToast();

  const [deleting, setDeleting] = useState(false);

  const properties: DetailProperty[] = [
    { id: "nickname", label: "Nickname", value: contact.nickname },
    {
      id: "birthday",
      label: "Birthday",
      value: contact.birthday ? formatLongDate(contact.birthday) : null,
    },
    {
      id: "created",
      label: "Created",
      value: contact.created ? formatDateTime(contact.created) : null,
    },
    {
      id: "modified",
      label: "Modified",
      value: contact.modified ? formatDateTime(contact.modified) : null,
    },
  ];

  const sections: DetailSection[] = [];

  // The name parts: the parts of the name the contact's name is
  // made of. They are a section of their own, so a contact with a
  // full name is not a page of empty fields.
  const nameRows: Array<[string, string | null]> = [
    ["Given name", contact.given_name],
    ["Family name", contact.family_name],
    ["Name prefix", contact.name_prefix],
    ["Name suffix", contact.name_suffix],
  ];
  const nameParts = nameRows.filter((row): row is [string, string] => Boolean(row[1]));
  if (nameParts.length > 0 || contact.additional_names.length > 0) {
    sections.push({
      id: "details",
      title: "Details",
      content: (
        <dl className="space-y-2">
          {nameParts.map(([label, value]) => (
            <DetailRow key={label} label={label} value={value} />
          ))}
          {contact.additional_names.length > 0 ? (
            <DetailRow label="Additional names" value={contact.additional_names.join(", ")} />
          ) : null}
        </dl>
      ),
    });
  }

  // The ways to reach the contact: the things a reader looks for.
  const groups: Array<[string, string[]]> = [
    ["Emails", contact.emails],
    ["Phones", contact.phones],
    ["URLs", contact.urls],
    ["Addresses", contact.addresses],
  ];
  if (groups.some(([, values]) => values.length > 0)) {
    sections.push({
      id: "contact-details",
      title: "Contact details",
      content: (
        <div className="space-y-3">
          {groups.map(([label, values]) => (
            <ValueGroup key={label} label={label} values={values} />
          ))}
        </div>
      ),
    });
  }

  if (contact.note) {
    sections.push({
      id: "note",
      title: "Note",
      content: <p className="text-body whitespace-pre-wrap text-ink">{contact.note}</p>,
    });
  }

  return (
    <>
      <EntityDetail
        title={contact.name}
        backTo={backTo}
        breadcrumbs={
          <Breadcrumbs
            items={[
              { label: "Productivity" },
              { label: "Contacts", to: "/contacts" },
              { label: contact.name },
            ]}
          />
        }
        actions={
          <>
            <Button type="button" variant="outline" onClick={() => onEditingChange(true)}>
              <Pencil aria-hidden="true" className="size-4" />
              Edit
            </Button>
            <Button type="button" variant="outline" onClick={() => setDeleting(true)}>
              <Trash2 aria-hidden="true" className="size-4" />
              Delete
            </Button>
          </>
        }
        summary={
          contact.title || contact.organization ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {contact.title ? <span>{contact.title}</span> : null}
              {contact.organization ? <span>{contact.organization}</span> : null}
            </span>
          ) : null
        }
        properties={properties}
        sections={sections}
      />

      <ContactFormDialog
        open={editing}
        onOpenChange={(open) => onEditingChange(open)}
        contact={contact}
        onSaved={() => onEditingChange(false)}
      />

      <ConfirmDialog
        open={deleting}
        title={`Delete "${contact.name}"?`}
        description="The contact is deleted. This cannot be undone."
        busy={deleteContact.isPending}
        onConfirm={() => {
          deleteContact.mutate(contact.uid, {
            onSuccess: () => {
              toast.push(`Deleted: ${contact.name}`, "success");
              onDeleted?.();
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => setDeleting(open)}
      />
    </>
  );
}
