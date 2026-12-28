import { useState } from "react";

import type { ConfigOption } from "@/api/types";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * The value of the select when no track is chosen.
 *
 * The select cannot carry an empty value, so the unset choice has a
 * name of its own and the empty value is what the field stores.
 */
const UNSET = "none";

/** The value of the select when the user wants a track of their own. */
const CUSTOM = "custom";

export interface MusicPickerProps {
  /** The id of the control, so a label can point at it. */
  id: string;
  /** The label of the field the picker belongs to. */
  label: string;
  /** The current value: an app-relative path or an http(s) URL. */
  value: string;
  /** The choices the field offers: the app's own tracks and the unset choice. */
  options: ConfigOption[];
  /** The change: the value the user chose. */
  onChange: (value: string) => void;
}

/**
 * The control of a music field.
 *
 * Three parts, one choice:
 *
 * - the **tracks**, the app's own tracks by name;
 * - a **custom URL**, for a track that lives somewhere else. The URL
 *   field is only there when the user is in custom mode: a URL box
 *   under every picker is a box nobody reads;
 * - the **unset choice**, which the field's own options name. The
 *   default track's unset choice is the silence, and a category's
 *   unset choice is the default track (ADR-049).
 *
 * The picker is a control and nothing more: the value and the change
 * are props, so the field row keeps owning the draft, the save and
 * the clear.
 */
export function MusicPicker({ id, label, value, options, onChange }: MusicPickerProps) {
  // The unset choice: the option with an empty value, if the field
  // offers one. The field's own options name it, so the picker says
  // what the empty value means in this field.
  const unset = options.find((option) => option.value === "");
  const tracks = options.filter((option) => option.value !== "");
  const builtin = tracks.find((option) => option.value === value);
  // The custom mode is the user's own doing: the empty value is the
  // unset choice, and only a URL of their own makes it a custom
  // track. The mode is local, so the field's value stays the value
  // the account has stored.
  const [customMode, setCustomMode] = useState(false);
  const isCustom = customMode || (value !== "" && !builtin);
  const selected = builtin ? builtin.value : isCustom ? CUSTOM : UNSET;

  return (
    <div className="space-y-3">
      <div>
        <Field>
          <FieldLabel htmlFor={id}>{`${label}, track`}</FieldLabel>
          <Select
            value={selected}
            onValueChange={(next) => {
              if (next === CUSTOM) {
                // The user wants a track of their own: the choice goes,
                // the URL field is theirs to fill.
                setCustomMode(true);
                if (builtin) onChange("");
                return;
              }
              setCustomMode(false);
              if (next === UNSET) {
                onChange("");
                return;
              }
              onChange(next);
            }}
          >
            <SelectTrigger id={id} className="w-full">
              <span className="min-w-0 truncate">
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent>
              {tracks.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
              <SelectItem value={CUSTOM}>Custom URL</SelectItem>
              <SelectItem value={UNSET}>{unset ? unset.label : "None"}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>

      {isCustom ? (
        <Field>
          <FieldLabel htmlFor={`${id}-url`}>{`${label}, custom URL`}</FieldLabel>
          <Input
            id={`${id}-url`}
            type="text"
            placeholder="https://example.com/night-hum.mp3 or a YouTube video or playlist link"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
          <FieldDescription className="text-label text-ink-muted">
            A YouTube video, playlist or YouTube Music link plays as background music.
          </FieldDescription>
        </Field>
      ) : null}
    </div>
  );
}
