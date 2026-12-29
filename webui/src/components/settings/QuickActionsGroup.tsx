import { useState } from "react";

import { ApiError } from "@/api/client";
import { usePatchUserConfig } from "@/api/mutations";
import { useUserConfig } from "@/api/queries";
import { GROUP_ROW, SettingsGroup } from "@/components/settings/SettingsGroup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { configSourceLabel, configStoredLabel } from "@/lib/config";
import { focusDurations } from "@/lib/focus-quick-starts";
import {
  MAX_QUICK_ACTIONS,
  QUICK_ACTIONS_PATH,
  quickActionCatalogue,
  quickActionIds,
  quickActionValue,
} from "@/lib/quick-actions";

/**
 * The quick action list of the phone's quick add tray (ADR-055).
 *
 * The tray's pills are the account's own list, and this group is
 * where the list is chosen: one row per action, a switch each, and
 * a cap. The list is stored as one string, the ids of the chosen
 * actions separated by commas, so the settings page and the tray
 * cannot disagree about what the account picked.
 *
 * The group owns a draft, the way a field owns one: the switches
 * edit the draft, and Save writes it. The Reset button clears the
 * stored list, and the app's own list comes back.
 *
 * The catalogue is read from the shared list of quick starts, so an
 * action that is not there cannot be chosen.
 */
export function QuickActionsGroup() {
  const config = useUserConfig();
  const patch = usePatchUserConfig();
  const fields = config.data?.fields ?? [];
  // The catalogue follows the quick starts, and the lengths of the
  // countdown sessions are the account's own.
  const catalogue = quickActionCatalogue(focusDurations(fields));
  const field = fields.find((entry) => entry.path === QUICK_ACTIONS_PATH);
  const stored = typeof field?.stored === "string" ? field.stored : null;

  // The list in effect: the stored one, or the app's own list when
  // the account has said nothing.
  const effective = quickActionIds(stored, catalogue);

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

  /** The order of the catalogue: the chosen actions keep it. */
  function ordered(ids: string[]): string[] {
    return [...ids].sort(
      (left, right) =>
        catalogue.findIndex((action) => action.id === left) -
        catalogue.findIndex((action) => action.id === right),
    );
  }

  function toggle(id: string, checked: boolean) {
    setDraft((current) => {
      if (!checked) return current.filter((entry) => entry !== id);
      if (current.includes(id) || current.length >= MAX_QUICK_ACTIONS) return current;
      return ordered([...current, id]);
    });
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
    <SettingsGroup
      title="Quick actions"
      description="The actions the phone's quick add menu offers, in the order they are shown."
    >
      {catalogue.map((action) => {
        const inputId = `quick-action-${action.id}`;
        const chosen = draft.includes(action.id);
        return (
          <div
            key={action.id}
            className={`grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] ${GROUP_ROW}`}
          >
            <div className="min-w-0 space-y-2">
              <Label htmlFor={inputId} className="text-body font-semibold text-ink">
                {action.label}
              </Label>
              <p className="text-label text-ink-muted">{action.detail}</p>
            </div>
            <div className="min-w-0">
              <Checkbox
                id={inputId}
                checked={chosen}
                disabled={!chosen && atCap}
                onCheckedChange={(checked) => toggle(action.id, checked === true)}
              />
            </div>
          </div>
        );
      })}

      <div className={GROUP_ROW}>
        <p className="text-body text-ink-muted">
          {draft.length} of {MAX_QUICK_ACTIONS} chosen.
          {atCap
            ? ` That is the most the menu holds. Untick one to choose another.`
            : " The menu shows the chosen actions, in the order of this list."}
        </p>

        <dl className="mt-3 min-w-0 space-y-1 text-label">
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
          <Button type="button" size="sm" onClick={save} disabled={patch.isPending || !changed}>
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
  );
}
