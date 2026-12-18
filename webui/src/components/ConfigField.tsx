import { useState } from "react";

import { ApiError } from "@/api/client";
import { usePatchUserConfig } from "@/api/mutations";
import type { ConfigField, ConfigFieldType } from "@/api/types";
import { BackgroundPicker } from "@/components/BackgroundPicker";
import { MusicPicker } from "@/components/MusicPicker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { configEffectiveLabel, configSourceLabel, configStoredLabel } from "@/lib/config";

export interface ConfigFieldProps {
  /** The descriptor of the field, straight from the document. */
  field: ConfigField;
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
 * The field shows three things, because the user needs all three to
 * know what an edit does:
 *
 * - the **effective value**: what the app uses right now;
 * - the **stored value**: what the configuration file says, which is
 *   "not set" when the file is silent;
 * - the **layer**: where the effective value came from.
 *
 * The edit follows the patch convention (ADR-038): a save sends the
 * new value, and a clear sends an explicit `null`, which removes the
 * key from the file and lets the value fall back to the environment
 * variable or the built-in default. A value the validator rejects is
 * refused by the API with a 422, and the message is shown here.
 */
export function ConfigField({ field }: ConfigFieldProps) {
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

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-body font-semibold text-ink">{field.label}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-body sm:grid-cols-2">
          <div className="flex gap-2">
            <dt className="text-ink-muted">Effective value</dt>
            <dd className="font-medium text-ink">{configEffectiveLabel(field.type, field.value)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-ink-muted">Stored value</dt>
            <dd className="font-medium text-ink">{configStoredLabel(field.stored)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-ink-muted">Layer</dt>
            <dd>
              <Badge variant="secondary">{configSourceLabel(field.source)}</Badge>
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-ink-muted">Path</dt>
            <dd className="font-mono text-label text-ink-muted">{field.path}</dd>
          </div>
        </dl>

        {field.env_var ? (
          <p className="text-label text-ink-muted">
            The environment variable <span className="font-mono">{field.env_var}</span> overrides this
            field while it is set.
          </p>
        ) : null}

        {field.readonly ? (
          <p className="text-label text-ink-muted">
            This field is the application&apos;s own state. It is shown here; it is not edited.
          </p>
        ) : null}

        {field.readonly ? null : (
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
            ) : (
              <>
                <Label htmlFor={inputId}>{field.label}</Label>
                {field.type === "boolean" ? (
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
              </>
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
      </CardContent>
    </Card>
  );
}
