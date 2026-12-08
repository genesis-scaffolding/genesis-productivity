import { useState } from "react";

import { ApiError } from "@/api/client";
import { useCreateContact, useUpdateContact } from "@/api/mutations";
import type { ContactCreateBody, ContactOut, ContactUpdateBody } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/providers/toast-provider";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { cn } from "@/lib/utils";

/**
 * The create and edit form of a contact.
 *
 * The draft of the form is local state: it is not shareable, it does
 * not outlive the dialog, and it is never in the query cache.
 *
 * The edit follows the patch convention (ADR-038): a field the user
 * did not touch is **absent** from the body, so it is not patched, and
 * a field the user emptied is an explicit `null`, so it is cleared.
 */

/** The draft of the form: every field is a string. */
export interface ContactDraft {
  name: string;
  given_name: string;
  family_name: string;
  additional_names: string;
  name_prefix: string;
  name_suffix: string;
  nickname: string;
  organization: string;
  title: string;
  emails: string;
  phones: string;
  urls: string;
  addresses: string;
  note: string;
  birthday: string;
}

/** The scalar fields of a contact: one value, clearable. */
const SCALAR_FIELDS = [
  "given_name",
  "family_name",
  "name_prefix",
  "name_suffix",
  "nickname",
  "organization",
  "title",
  "note",
  "birthday",
] as const;

/** The multi-value fields of a contact: one value per line. */
const LIST_FIELDS = ["additional_names", "emails", "phones", "urls", "addresses"] as const;

/** The empty draft of a new contact. */
export function emptyContactDraft(): ContactDraft {
  return {
    name: "",
    given_name: "",
    family_name: "",
    additional_names: "",
    name_prefix: "",
    name_suffix: "",
    nickname: "",
    organization: "",
    title: "",
    emails: "",
    phones: "",
    urls: "",
    addresses: "",
    note: "",
    birthday: "",
  };
}

/** The draft of an existing contact. */
export function contactDraft(contact: ContactOut): ContactDraft {
  return {
    name: contact.name,
    given_name: contact.given_name ?? "",
    family_name: contact.family_name ?? "",
    additional_names: contact.additional_names.join("\n"),
    name_prefix: contact.name_prefix ?? "",
    name_suffix: contact.name_suffix ?? "",
    nickname: contact.nickname ?? "",
    organization: contact.organization ?? "",
    title: contact.title ?? "",
    emails: contact.emails.join("\n"),
    phones: contact.phones.join("\n"),
    urls: contact.urls.join("\n"),
    addresses: contact.addresses.join("\n"),
    note: contact.note ?? "",
    birthday: contact.birthday ?? "",
  };
}

/** Split a textarea into the values of a multi-value field. */
export function splitLines(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/**
 * The body of a contact patch.
 *
 * Only the fields the user changed are in the body. A field that was
 * set and is now empty is an explicit `null`, so it is cleared; a
 * field that was empty and is still empty is absent, so it is not
 * patched.
 */
export function buildContactPatch(contact: ContactOut, draft: ContactDraft): ContactUpdateBody {
  const body: ContactUpdateBody = {};

  const name = draft.name.trim();
  if (name !== contact.name) {
    body.name = name;
  }

  for (const field of SCALAR_FIELDS) {
    const current = contact[field] ?? "";
    const next = draft[field].trim();
    if (next === current) continue;
    body[field] = next === "" ? null : next;
  }

  for (const field of LIST_FIELDS) {
    const current = contact[field];
    const next = splitLines(draft[field]);
    if (next.length === current.length && next.every((value, index) => value === current[index])) {
      continue;
    }
    body[field] = next.length === 0 ? null : next;
  }

  return body;
}

/** The body of a contact creation. */
export function buildContactCreate(draft: ContactDraft): ContactCreateBody {
  const body: Record<string, unknown> = { name: draft.name.trim() };

  for (const field of SCALAR_FIELDS) {
    const value = draft[field].trim();
    if (value !== "") body[field] = value;
  }

  for (const field of LIST_FIELDS) {
    body[field] = splitLines(draft[field]);
  }

  return body as unknown as ContactCreateBody;
}

export interface ContactFormDialogProps {
  /** The dialog is open. */
  open: boolean;
  /** The dialog was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The contact to edit. Null creates a contact. */
  contact?: ContactOut | null;
  /** The contact was saved. */
  onSaved?: (contact: ContactOut) => void;
}

/**
 * The body of the contact form.
 *
 * It is a component of its own, mounted only while the dialog is
 * open, so its draft is seeded from the contact when it opens and is
 * never the draft of an earlier open.
 */
function ContactFormBody({
  contact,
  onSaved,
  onDone,
}: {
  contact: ContactOut | null;
  onSaved?: (contact: ContactOut) => void;
  onDone: () => void;
}) {
  const createContact = useCreateContact();
  const updateContact = useUpdateContact();
  const toast = useToast();

  const [draft, setDraft] = useState<ContactDraft>(() =>
    contact ? contactDraft(contact) : emptyContactDraft(),
  );

  const busy = createContact.isPending || updateContact.isPending;

  function set(field: keyof ContactDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.name.trim()) {
      toast.push("The name is required.", "danger");
      return;
    }

    try {
      if (contact) {
        const saved = await updateContact.mutateAsync({
          uid: contact.uid,
          body: buildContactPatch(contact, draft),
        });
        toast.push(`Updated: ${saved.name}`, "success");
        onSaved?.(saved);
      } else {
        const created = await createContact.mutateAsync(buildContactCreate(draft));
        toast.push(`Created: ${created.name}`, "success");
        onSaved?.(created);
      }
      onDone();
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The contact was not saved.", "danger");
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="space-y-1.5">
        <Label htmlFor="contact-form-name">Name</Label>
        <Input
          id="contact-form-name"
          value={draft.name}
          autoFocus
          onChange={(event) => set("name", event.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-given-name">Given name</Label>
          <Input
            id="contact-form-given-name"
            value={draft.given_name}
            onChange={(event) => set("given_name", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-family-name">Family name</Label>
          <Input
            id="contact-form-family-name"
            value={draft.family_name}
            onChange={(event) => set("family_name", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-nickname">Nickname</Label>
          <Input
            id="contact-form-nickname"
            value={draft.nickname}
            onChange={(event) => set("nickname", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-organization">Organization</Label>
          <Input
            id="contact-form-organization"
            value={draft.organization}
            onChange={(event) => set("organization", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-title">Title</Label>
          <Input
            id="contact-form-title"
            value={draft.title}
            onChange={(event) => set("title", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-birthday">Birthday</Label>
          <Input
            id="contact-form-birthday"
            type="date"
            value={draft.birthday}
            onChange={(event) => set("birthday", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-name-prefix">Name prefix</Label>
          <Input
            id="contact-form-name-prefix"
            value={draft.name_prefix}
            onChange={(event) => set("name_prefix", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-name-suffix">Name suffix</Label>
          <Input
            id="contact-form-name-suffix"
            value={draft.name_suffix}
            onChange={(event) => set("name_suffix", event.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="contact-form-additional-names">Additional names (one per line)</Label>
        <Textarea
          id="contact-form-additional-names"
          rows={2}
          value={draft.additional_names}
          onChange={(event) => set("additional_names", event.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-emails">Emails (one per line)</Label>
          <Textarea
            id="contact-form-emails"
            rows={3}
            value={draft.emails}
            onChange={(event) => set("emails", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-phones">Phones (one per line)</Label>
          <Textarea
            id="contact-form-phones"
            rows={3}
            value={draft.phones}
            onChange={(event) => set("phones", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-urls">URLs (one per line)</Label>
          <Textarea
            id="contact-form-urls"
            rows={3}
            value={draft.urls}
            onChange={(event) => set("urls", event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact-form-addresses">Addresses (one per line)</Label>
          <Textarea
            id="contact-form-addresses"
            rows={3}
            value={draft.addresses}
            onChange={(event) => set("addresses", event.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="contact-form-note">Note</Label>
        <Textarea
          id="contact-form-note"
          rows={3}
          value={draft.note}
          onChange={(event) => set("note", event.target.value)}
        />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : contact ? "Save" : "Add"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * The create and edit dialog of a contact.
 *
 * One form, two callers: the contacts page's "New contact" button
 * creates one, and a contact's edit action edits one.
 */
export function ContactFormDialog({
  open,
  onOpenChange,
  contact = null,
  onSaved,
}: ContactFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(DIALOG_BOUND, "sm:max-w-2xl")}>
        <DialogHeader>
          <DialogTitle>{contact ? "Edit contact" : "New contact"}</DialogTitle>
          <DialogDescription>
            A name is required. The other fields are optional; emptying one clears it.
          </DialogDescription>
        </DialogHeader>

        <ContactFormBody
          key={contact?.uid ?? "new"}
          contact={contact}
          onSaved={onSaved}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
