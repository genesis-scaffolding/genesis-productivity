import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { useContact } from "@/api/queries";
import { ContactDetailPanel } from "@/components/contacts/ContactDetailPanel";
import { EntityDetailNotFound, EntityDetailSkeleton } from "@/components/detail/EntityDetailStates";
import { safeInternalPath } from "@/lib/navigation";

/**
 * The detail of one contact.
 *
 * The detail is a path route, so its URL is the shareable artifact:
 * pasting `/contacts/<uid>` into a fresh tab opens the contact. The
 * back link is a link too, and it points at the contacts list.
 *
 * The view shows the fields of the contact, and the ones that are
 * empty are not shown. The edit mode lives in the URL (`?mode=edit`),
 * so the edit is linkable too.
 *
 * The route owns the URL and the fetching. The panel owns the
 * contact's own meaning, and the shared frame owns the layout.
 */
export function ContactDetail() {
  const { uid } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const query = useContact(uid);
  const contact = query.data ?? null;

  const backTo = safeInternalPath(searchParams.get("returnTo"), "/contacts");
  const editing = searchParams.get("mode") === "edit";

  function setMode(mode: string | null) {
    const next = new URLSearchParams(searchParams);
    if (mode === null) next.delete("mode");
    else next.set("mode", mode);
    setSearchParams(next, { replace: true });
  }

  if (query.isPending) {
    return <EntityDetailSkeleton />;
  }

  if (query.isError || !contact) {
    return <EntityDetailNotFound title="Contact not found" backTo={backTo} />;
  }

  return (
    <ContactDetailPanel
      contact={contact}
      backTo={backTo}
      editing={editing}
      onEditingChange={(next) => setMode(next ? "edit" : null)}
      onDeleted={() => navigate(backTo)}
    />
  );
}
