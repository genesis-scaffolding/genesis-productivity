import { useState } from "react";

import { ApiError } from "@/api/client";
import { usePatchUserConfig } from "@/api/mutations";
import type { ConfigField, ConfigFieldType } from "@/api/types";
import { BackgroundPicker } from "@/components/BackgroundPicker";
import { MusicPicker } from "@/components/MusicPicker";
import { GROUP_ROW } from "@/components/settings/SettingsGroup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { configEffectiveLabel, configSourceLabel, configStoredLabel } from "@/lib/config";

export interface ConfigFieldProps {
  /** The descriptor of the field, straight from the document. */
  field: ConfigField;
  /**
   * The shape of the field.
   *
   * `row` is a row inside a group: the label and the values on the
   * left, the control and the buttons on the right. `tile` is a tile
   * in a grid of tiles, for the fields that are a list of choices
   * (the backgrounds of the focus categories).
   */
  variant?: "row" | "tile";
}

/** The draft of a field: a string for the text fields, a boolean for the switch. */
type Draft = string | boolean;

/** The draft a field starts with: its effective value. */
function draftFor(type: ConfigFieldType, value: unknown): Draft {
  if (type === "boolean") return Boolean(value);
  if (value === null || value === undefined) return "";
  return String(value);
}

/**
 * One field of the user's configuration.
 *
 * The component renders a descriptor, so the settings page does not
 * know what a field is: it maps the document's fields onto this
 * component and the page grows a new field without a line of page
 * code.
 *
 * The field is a **row** inside a group (ADR-047): the label of the
 * field, the control, the Save and the Clear buttons, and the values
 * the field has. The four words stay, because they are the
 * vocabulary of a setting: the **effective value** (what the app uses
 * right now), the **stored value** (what the configuration file says,
 * which is "not set" when the file is silent) and the **layer** (where
 * the effective value came from), plus the **path** of the field.
 *
 * The edit follows the patch convention (ADR-038): a save sends the
 * new value, and a clear sends an explicit `null`, which removes the
 * key from the file and lets the value fall back to the environment
 * variable or the built-in default. A value the validator rejects is
 * refused by the API with a 422, and the message is shown here.
 */
export function ConfigField({ field, variant = "row" }: ConfigFieldProps) {
  const patch = usePatchUserConfig();
  const [draft, setDraft] = useState<Draft>(() => draftFor(field.type, field.value));
  const [localError, setLocalError] = useState<string | null>(null);
  const [synced, setSynced] = useState<{ value: unknown; stored: unknown }>({
    value: field.value,
    stored: field.stored,
  });

  // A new value from the document wins: the draft follows the field
  // it edits. The user's own typing does not change the document,
  // so the draft is not reset while it is being typed.
  if (synced.value !== field.value || synced.stored !== field.stored) {
    setSynced({ value: field.value, stored: field.stored });
    setDraft(draftFor(field.type, field.value));
    setLocalError(null);
  }

  const error = localError ?? (patch.error instanceof ApiError ? patch.error.message : null);

  async function save() {
    setLocalError(null);

    let value: unknown;
    if (field.type === "boolean") {
      value = Boolean(draft);
    } else if (field.type === "integer") {
      const parsed = Number(draft);
      if (!Number.isInteger(parsed)) {
        setLocalError(`${field.path} must be an integer.`);
        return;
      }
      value = parsed;
    } else {
      value = String(draft);
    }

    try {
      await patch.mutateAsync({ [field.section]: { [field.key]: value } });
    } catch {
      // The error is rendered from the mutation's state.
    }
  }

  async function clear() {
    setLocalError(null);
    try {
      await patch.mutateAsync({ [field.section]: { [field.key]: null } });
    } catch {
      // The error is rendered from the mutation's state.
    }
  }

  const inputId = `config-${field.path.replace(/[^a-zA-Z0-9]+/g, "-")}`;
  const isTile = variant === "tile";

  // The background picker carries its own label (it names the field
  // it belongs to, so eleven pickers are eleven different pickers for
  // a screen reader). The other fields take the row's own label as
  // the label of the control, so the label is not said twice.
  const heading =
    field.type === "background" ? (
      <div className="text-body font-semibold text-ink">{field.label}</div>
    ) : (
      <FieldLabel htmlFor={inputId} className="text-body font-semibold text-ink">
        {field.label}
      </FieldLabel>
    );

  return (
    <div
      className={
        isTile
          ? "space-y-3 rounded-[var(--radius)] border border-line p-3"
          : `grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] ${GROUP_ROW}`
      }
    >
      <div className="min-w-0 space-y-2">
        {heading}

        <dl className="min-w-0 space-y-1 text-label">
          <div className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-ink-muted">Effective value</dt>
            <dd className="min-w-0 truncate font-medium text-ink">
              {configEffectiveLabel(field.type, field.value)}
            </dd>
          </div>
          <div className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-ink-muted">Stored value</dt>
            <dd className="min-w-0 truncate font-medium text-ink">{configStoredLabel(field.stored)}</dd>
          </div>
          <div className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-ink-muted">Layer</dt>
            <dd className="min-w-0">
              <Badge variant="secondary">{configSourceLabel(field.source)}</Badge>
            </dd>
          </div>
          <div className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-ink-muted">Path</dt>
            <dd className="min-w-0 truncate font-mono text-label text-ink-muted">{field.path}</dd>
          </div>
        </dl>

        {field.env_var ? (
          <p className="text-label text-ink-muted">
            The environment variable <span className="font-mono">{field.env_var}</span> overrides this
            field while it is set.
          </p>
        ) : null}
      </div>

      <div className="min-w-0 space-y-3">
        {field.readonly ? (
          <p className="text-label text-ink-muted">
            This field is the application&apos;s own state. It is shown here; it is not edited.
          </p>
        ) : (
          <div className="space-y-2">
            {field.type === "background" ? (
              <BackgroundPicker
                id={inputId}
                label={field.label}
                value={String(draft)}
                options={field.options ?? []}
                onChange={(next) => setDraft(next)}
              />
            ) : field.type === "music" ? (
              <MusicPicker
                id={inputId}
                label={field.label}
                value={String(draft)}
                options={field.options ?? []}
                onChange={(next) => setDraft(next)}
              />
            ) : field.type === "boolean" ? (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={inputId}
                  checked={draft === true}
                  onCheckedChange={(checked) => setDraft(checked === true)}
                />
                <span className="text-body text-ink-muted">{draft === true ? "on" : "off"}</span>
              </div>
            ) : (
              <Input
                id={inputId}
                type={field.type === "integer" ? "number" : "text"}
                value={String(draft)}
                onChange={(event) => setDraft(event.target.value)}
              />
            )}
          </div>
        )}

        {field.readonly || !field.help ? null : (
          <p className="text-label text-ink-muted">{field.help}</p>
        )}

        {error ? (
          <p role="alert" className="text-body text-danger">
            {error}
          </p>
        ) : null}

        {field.readonly ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={save} disabled={patch.isPending}>
              {patch.isPending ? "Saving..." : "Save"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={clear}
              disabled={patch.isPending || !field.clearable || field.stored === null}
              title={
                field.clearable
                  ? "Remove the value from the configuration file. The value falls back to the default."
                  : "This field cannot be cleared."
              }
            >
              Clear
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
