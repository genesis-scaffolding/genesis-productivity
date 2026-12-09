import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useDeleteContact } from "@/api/mutations";
import { useContact } from "@/api/queries";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ContactFormDialog } from "@/components/ContactFormDialog";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatLongDate } from "@/lib/calendar";
import { formatDateTime } from "@/lib/format";
import { safeInternalPath } from "@/lib/navigation";
import { useToast } from "@/providers/toast-provider";

/**
 * The detail of one contact.
 *
 * The detail is a path route, so its URL is the shareable artifact:
 * pasting `/contacts/<uid>` into a fresh tab opens the contact. The
 * back link is a link too, and it points at the contacts list.
 *
 * The view shows every field of the contact. The edit mode lives in
 * the URL (`?mode=edit`), so the edit is linkable too.
 */

/** One field of the contact. */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">{label}</p>
      <p className="text-body break-words text-ink">{value}</p>
    </div>
  );
}

/** A list field of the contact. */
function ListField({ label, values }: { label: string; values: string[] }) {
  return (
    <div className="space-y-0.5">
      <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">{label}</p>
      {values.length === 0 ? (
        <p className="text-body text-ink-muted">—</p>
      ) : (
        <ul className="space-y-0.5">
          {values.map((value) => (
            <li key={value} className="text-body break-words text-ink">
              {value}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The contact detail.
 */
export function ContactDetail() {
  const { uid } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const deleteContact = useDeleteContact();

  const [deleting, setDeleting] = useState(false);

  const query = useContact(uid);
  const contact = query.data ?? null;

  const returnTo = searchParams.get("returnTo");
  const backTo = safeInternalPath(returnTo, "/contacts");
  const editing = searchParams.get("mode") === "edit";

  function setMode(mode: string | null) {
    const next = new URLSearchParams(searchParams);
    if (mode === null) next.delete("mode");
    else next.set("mode", mode);
    setSearchParams(next, { replace: true });
  }

  if (query.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (query.isError || !contact) {
    return (
      <div className="space-y-4">
        <Breadcrumbs items={[{ label: "Productivity" }, { label: "Contacts" }, { label: "Not found" }]} />
        <h2 className="text-title font-semibold text-ink">Contact not found</h2>
        <Button variant="outline" size="sm" asChild>
          <Link to="/contacts">Back to the contacts</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={contact.name}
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
            <Button type="button" variant="outline" onClick={() => setMode("edit")}>
              <Pencil aria-hidden="true" className="size-4" />
              Edit
            </Button>
            <Button type="button" variant="outline" onClick={() => setDeleting(true)}>
              <Trash2 aria-hidden="true" className="size-4" />
              Delete
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link to={backTo}>Back to the contacts</Link>
        </Button>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Name" value={contact.name} />
        <Field label="Given name" value={contact.given_name ?? "—"} />
        <Field label="Family name" value={contact.family_name ?? "—"} />
        <Field label="Name prefix" value={contact.name_prefix ?? "—"} />
        <Field label="Name suffix" value={contact.name_suffix ?? "—"} />
        <Field label="Nickname" value={contact.nickname ?? "—"} />
        <Field label="Organization" value={contact.organization ?? "—"} />
        <Field label="Title" value={contact.title ?? "—"} />
        <Field label="Birthday" value={contact.birthday ? formatLongDate(contact.birthday) : "—"} />
        <ListField label="Additional names" values={contact.additional_names} />
        <ListField label="Emails" values={contact.emails} />
        <ListField label="Phones" values={contact.phones} />
        <ListField label="URLs" values={contact.urls} />
        <ListField label="Addresses" values={contact.addresses} />
        <Field label="Note" value={contact.note ?? "—"} />
        <Field label="Created" value={contact.created ? formatDateTime(contact.created) : "—"} />
        <Field label="Modified" value={contact.modified ? formatDateTime(contact.modified) : "—"} />
      </section>

      <ContactFormDialog
        open={editing}
        onOpenChange={(open) => setMode(open ? "edit" : null)}
        contact={contact}
        onSaved={() => setMode(null)}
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
              navigate(backTo);
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => setDeleting(open)}
      />
    </div>
  );
}
