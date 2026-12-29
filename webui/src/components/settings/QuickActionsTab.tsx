import { ClipboardList, ClipboardPlus, Contact, FolderPlus, StickyNote } from "lucide-react";
import { useState } from "react";

import { ApiError } from "@/api/client";
import { usePatchUserConfig } from "@/api/mutations";
import { useUserConfig } from "@/api/queries";
import { GROUP_ROW, SettingsGroup } from "@/components/settings/SettingsGroup";
import { SessionTypeIcon } from "@/components/session-types/SessionTypeIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { configSourceLabel, configStoredLabel } from "@/lib/config";
import { focusDurations } from "@/lib/focus-quick-starts";
import {
  MAX_QUICK_ACTIONS,
  QUICK_ACTIONS_PATH,
  addQuickAction,
  moveQuickAction,
  quickActionCatalogue,
  quickActionTokens,
  quickActionValue,
  removeQuickAction,
  type QuickAction,
} from "@/lib/quick-actions";

import { AvailableActionsGroup } from "./AvailableActionsGroup";
import { QuickActionsGroup } from "./QuickActionsGroup";

/**
 * The icon of an item.
 *
 * The decoration of the row, drawn the way the tray draws it: the
 * same icons, so the settings page and the tray show the same thing.
 * A session item carries its session type's own icon, drawn by name
 * through the session types' icon component, so the two surfaces
 * cannot drift on what an icon looks like (ADR-056).
 */
function actionIcon(action: QuickAction): React.ReactNode {
  switch (action.kind) {
    case "task":
      return <ClipboardPlus aria-hidden="true" className="size-4 shrink-0" />;
    case "journal":
      return <StickyNote aria-hidden="true" className="size-4 shrink-0" />;
    case "project":
      return <FolderPlus aria-hidden="true" className="size-4 shrink-0" />;
    case "contact":
      return <Contact aria-hidden="true" className="size-4 shrink-0" />;
    case "session-dialog":
      return <ClipboardList aria-hidden="true" className="size-4 shrink-0" />;
    case "session":
      return action.sessionType ? (
        <SessionTypeIcon name={action.sessionType.icon} className="size-4 shrink-0" />
      ) : null;
  }
}

/**
 * The quick action list of the phone's quick add tray (ADR-055).
 *
 * The tab shows the menu as the tray shows it: the chosen actions,
 * in the order the tray draws them, with an order control on every
 * row. The layout is two cards (the round-3 plan, section 6 Task A):
 * "In the quick menu", the chosen list in the chosen order, and
 * "Available actions", the catalogue minus the chosen, grouped by
 * kind. On the desktop the cards sit side by side; on the phone they
 * stack.
 *
 * The tab owns the draft, the way a field owns one: the rows edit
 * the draft, and Save writes it. The order of the draft is the
 * order Save writes, and an added action is appended: the list is
 * never re-sorted into the catalogue's order (the round-3 plan's
 * defect 2). The Reset button clears the stored list, and the app's
 * own list comes back.
 *
 * The catalogue is the fixed actions plus the session types: the
 * menu names a session type by id and never carries its fields
 * (ADR-056, ADR-057). The stored list holds tokens; a bare id of
 * the old vocabulary is migrated on the read side (ADR-057).
 */
export function QuickActionsTab() {
  const config = useUserConfig();
  const patch = usePatchUserConfig();
  const fields = config.data?.fields ?? [];
  // The catalogue follows the session types, and the lengths of the
  // countdown sessions are the account's own.
  const sessionTypesField = fields.find((entry) => entry.path === "session_types.items");
  const storedSessionTypes =
    typeof sessionTypesField?.stored === "string" ? sessionTypesField.stored : null;
  const catalogue = quickActionCatalogue(focusDurations(fields), storedSessionTypes);
  const field = fields.find((entry) => entry.path === QUICK_ACTIONS_PATH);
  const stored = typeof field?.stored === "string" ? field.stored : null;

  // The list in effect: the stored one, or the app's own list when
  // the account has said nothing.
  const effective = quickActionTokens(stored, catalogue);

  const [draft, setDraft] = useState<string[]>(() => effective);
  const [synced, setSynced] = useState<string | null>(stored);
  // A new value from the document wins: the draft follows the
  // document, not the other way round.
  if (synced !== stored) {
    setSynced(stored);
    setDraft(effective);
  }

  const atCap = draft.length >= MAX_QUICK_ACTIONS;
  const changed = quickActionValue(draft) !== quickActionValue(effective);
  const error = patch.error instanceof ApiError ? patch.error.message : null;

  // The chosen items, in the chosen order: the draft's order, not
  // the catalogue's.
  const chosen = draft
    .map((token) => catalogue.find((action) => action.token === token))
    .filter((action): action is QuickAction => action !== undefined);
  const available = catalogue.filter((action) => !draft.includes(action.token));

  function move(token: string, delta: number) {
    setDraft((current) => moveQuickAction(current, token, delta));
  }

  function add(token: string) {
    setDraft((current) => addQuickAction(current, token));
  }

  function remove(token: string) {
    setDraft((current) => removeQuickAction(current, token));
  }

  async function save() {
    try {
      await patch.mutateAsync({ quick_actions: { items: quickActionValue(draft) } });
    } catch {
      // The error is rendered from the mutation's state.
    }
  }

  async function reset() {
    try {
      // The field's clear: the stored list goes and the app's own
      // list comes back.
      await patch.mutateAsync({ quick_actions: { items: null } });
    } catch {
      // The error is rendered from the mutation's state.
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <SettingsGroup
        title="In the quick menu"
        description="The actions the phone's quick add menu offers, in the order they are shown."
      >
        <QuickActionsGroup chosen={chosen} onMove={move} onRemove={remove} renderIcon={actionIcon} />

        <div className={GROUP_ROW}>
          <p className="text-body text-ink-muted">
            {draft.length} of {MAX_QUICK_ACTIONS} chosen.
            {atCap
              ? " That is the most the menu holds. Remove one to add another."
              : " The menu shows the chosen actions, in the order of this list."}
          </p>

          <dl className="mt-3 space-y-1 text-label">
            <div className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-ink-muted">Stored value</dt>
              <dd className="min-w-0 truncate font-medium text-ink">
                {configStoredLabel(stored)}
              </dd>
            </div>
            <div className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-ink-muted">Layer</dt>
              <dd className="min-w-0">
                <Badge variant="secondary">{configSourceLabel(field?.source ?? "default")}</Badge>
              </dd>
            </div>
          </dl>

          {error ? (
            <p role="alert" className="mt-3 text-body text-danger">
              {error}
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={save}
              disabled={patch.isPending || !changed}
            >
              {patch.isPending ? "Saving..." : "Save"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={reset}
              disabled={patch.isPending || stored === null}
              title="Remove the list from the configuration file. The app's own list comes back."
            >
              Reset to default
            </Button>
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup
        title="Available actions"
        description="The actions the app offers that are not in the menu yet."
      >
        <AvailableActionsGroup available={available} onAdd={add} atCap={atCap} renderIcon={actionIcon} />
      </SettingsGroup>
    </div>
  );
}
