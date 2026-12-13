import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";

import { ApiError } from "@/api/client";
import { useDeleteContact } from "@/api/mutations";
import type { ContactOut } from "@/api/types";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ContactFormDialog } from "@/components/ContactFormDialog";
import { EntityDetail } from "@/components/detail/EntityDetail";
import { DetailRowList, type DetailProperty } from "@/components/detail/DetailProperties";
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
 * The values of one way to reach the contact.
 *
 * A contact can have more than one email, more than one phone. The
 * values are a list, one under the other.
 */
function ContactValues({ values }: { values: string[] }) {
  return (
    <ul className="space-y-0.5">
      {values.map((value) => (
        <li key={value} className="break-words">
          {value}
        </li>
      ))}
    </ul>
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
    { id: "organization", label: "Organization", value: contact.organization },
    { id: "job-title", label: "Job title", value: contact.title },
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
  const nameParts: DetailProperty[] = [
    { id: "given-name", label: "Given name", value: contact.given_name },
    { id: "family-name", label: "Family name", value: contact.family_name },
    { id: "name-prefix", label: "Name prefix", value: contact.name_prefix },
    { id: "name-suffix", label: "Name suffix", value: contact.name_suffix },
    {
      id: "additional-names",
      label: "Additional names",
      value: contact.additional_names.length > 0 ? contact.additional_names.join(", ") : null,
    },
  ].filter((row) => row.value !== null && row.value !== undefined && row.value !== "");
  if (nameParts.length > 0) {
    sections.push({
      id: "details",
      title: "Details",
      content: <DetailRowList rows={nameParts} />,
    });
  }

  // The ways to reach the contact: the things a reader looks for.
  const groups: DetailProperty[] = [
    {
      id: "emails",
      label: "Emails",
      value: contact.emails.length > 0 ? <ContactValues values={contact.emails} /> : null,
    },
    {
      id: "phones",
      label: "Phones",
      value: contact.phones.length > 0 ? <ContactValues values={contact.phones} /> : null,
    },
    {
      id: "urls",
      label: "URLs",
      value: contact.urls.length > 0 ? <ContactValues values={contact.urls} /> : null,
    },
    {
      id: "addresses",
      label: "Addresses",
      value: contact.addresses.length > 0 ? <ContactValues values={contact.addresses} /> : null,
    },
  ].filter((row) => row.value !== null && row.value !== undefined);
  if (groups.length > 0) {
    sections.push({
      id: "contact-details",
      title: "Contact details",
      content: <DetailRowList rows={groups} />,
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
