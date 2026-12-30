import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { ApiError } from "@/api/client";
import { usePatchUserConfig } from "@/api/mutations";
import { useUserConfig } from "@/api/queries";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SessionTypeDialog } from "@/components/SessionTypeDialog";
import { GROUP_ROW, SettingsGroup } from "@/components/settings/SettingsGroup";
import { buildSessionTypeColumns } from "@/components/session-types/session-type-columns";
import { ListTable } from "@/components/table/ListTable";
import { Button } from "@/components/ui/button";
import { focusDurations } from "@/lib/focus-quick-starts";
import {
  MAX_SESSION_TYPES,
  SESSION_TYPES_PATH,
  builtinSessionTypes,
  parseSessionTypes,
  sessionTypesValue,
  type SessionType,
} from "@/lib/session-types";

/**
 * The session types of the account, in the Focus settings tab.
 *
 * The section is the definition surface (ADR-056): the six built-in
 * types, read-only, in a table of their own, and the account's own
 * types, editable, in a table of their own with the row actions
 * Edit and Delete. The "Add type" button opens the adapted dialog,
 * and the count line says "N of 20 types".
 *
 * The tables are the app's `DataTable` through the `ListTable`
 * shell, with `pager={false}`: a settings section has one page, and
 * "6 of 6 / Page 1 of 1" is noise. The phone gets cards: the
 * table/cards decision is the shell's.
 *
 * The types are entities: they are written when they are created,
 * edited or deleted, and they are not a draft.
 */
export function SessionTypesGroup() {
  const config = useUserConfig();
  const patch = usePatchUserConfig();
  const fields = config.data?.fields ?? [];
  const durations = focusDurations(fields);
  const storedField = fields.find((field) => field.path === SESSION_TYPES_PATH);
  const stored = typeof storedField?.stored === "string" ? storedField.stored : null;

  const builtins = builtinSessionTypes(durations);
  const custom = parseSessionTypes(stored);

  const [dialog, setDialog] = useState<{ open: boolean; type: SessionType | null }>({
    open: false,
    type: null,
  });
  const [deleting, setDeleting] = useState<SessionType | null>(null);

  const atCap = custom.length >= MAX_SESSION_TYPES;
  const error = patch.error instanceof ApiError ? patch.error.message : null;

  function openAdd() {
    setDialog({ open: true, type: null });
  }

  function openEdit(type: SessionType) {
    setDialog({ open: true, type });
  }

  async function confirmDelete() {
    if (deleting === null) return;
    try {
      const types = custom.filter((entry) => entry.id !== deleting.id);
      await patch.mutateAsync({ session_types: { items: sessionTypesValue(types) } });
      setDeleting(null);
    } catch {
      // The error is rendered from the mutation's state.
    }
  }

  return (
    <SettingsGroup
      title="Session types"
      description="The sessions the focus page's start menu offers: the app's six, and the ones you define."
    >
      <div className={`${GROUP_ROW} space-y-3`}>
        <h4 className="text-body font-semibold text-ink">Built-in types</h4>
        <ListTable<SessionType>
          columns={buildSessionTypeColumns()}
          rows={[...builtins]}
          getRowId={(type) => type.id}
          getRowLabel={(type) => type.label}
          page={1}
          pageSize={MAX_SESSION_TYPES}
          total={builtins.length}
          onPageChange={() => undefined}
          pager={false}
          density="compact"
          caption="The built-in session types, read-only"
          emptyState="No built-in types."
        />
        <p className="text-label text-ink-muted">
          The work session and the two breaks are as long as the session durations above.
        </p>
      </div>

      <div className={`${GROUP_ROW} space-y-3`}>
        <h4 className="text-body font-semibold text-ink">Your types</h4>
        {custom.length === 0 ? (
          <p className="text-body text-ink-muted">
            No types of your own yet. Define one and the focus page's start menu offers it.
          </p>
        ) : (
          <ListTable<SessionType>
            columns={buildSessionTypeColumns({
              actions: (type) => [
                {
                  label: "Edit",
                  icon: <Pencil aria-hidden="true" className="size-4" />,
                  onSelect: () => openEdit(type),
                },
                {
                  label: "Delete",
                  icon: <Trash2 aria-hidden="true" className="size-4" />,
                  danger: true,
                  separatorBefore: true,
                  onSelect: () => setDeleting(type),
                },
              ],
            })}
            rows={custom}
            getRowId={(type) => type.id}
            getRowLabel={(type) => type.label}
            page={1}
            pageSize={MAX_SESSION_TYPES}
            total={custom.length}
            onPageChange={() => undefined}
            pager={false}
            density="compact"
            caption="The session types the account defined"
            emptyState="No types of your own."
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-body text-ink-muted">
            {custom.length} of {MAX_SESSION_TYPES} types.
            {atCap ? " That is the most an account holds. Delete one to define another." : ""}
          </p>
          <Button type="button" size="sm" onClick={openAdd} disabled={atCap || patch.isPending}>
            <Plus aria-hidden="true" className="size-4" />
            Add type
          </Button>
        </div>

        {error ? (
          <p role="alert" className="text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {/* The dialog is keyed by the edit, so its draft is the edit's
          draft and never an earlier one's. */}
      <SessionTypeDialog
        key={dialog.type?.id ?? "new"}
        open={dialog.open}
        onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
        type={dialog.type}
        existing={custom}
        onSaved={() => setDialog({ open: false, type: null })}
      />

      <ConfirmDialog
        open={deleting !== null}
        title="Delete session type"
        description={
          deleting === null
            ? ""
            : `Delete "${deleting.label}"? The focus page's start menu no longer offers it.`
        }
        confirmLabel="Delete"
        busy={patch.isPending}
        onConfirm={() => void confirmDelete()}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </SettingsGroup>
  );
}