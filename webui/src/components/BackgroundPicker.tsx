import { useState } from "react";

import type { ConfigOption } from "@/api/types";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** The value of the select when the choice is not one of the built-ins. */
const CUSTOM = "custom";

export interface BackgroundPickerProps {
  /** The id of the control, so a label can point at it. */
  id: string;
  /** The label of the field the picker belongs to. */
  label: string;
  /** The current value: an app-relative path or an http(s) URL. */
  value: string;
  /** The built-in backgrounds the catalogue offers. */
  options: ConfigOption[];
  /** The change: the value the user chose. */
  onChange: (value: string) => void;
}

/**
 * The control of a background field.
 *
 * Three parts, one choice:
 *
 * - the **built-ins**, the app's own images, by name;
 * - a **custom URL**, for an image that lives somewhere else. The URL
 *   field is only there when the user is in custom mode: a URL box
 *   under every picker is a box nobody reads;
 * - a **thumbnail** of the current choice beside the choice itself, so
 *   the user sees the image they picked and not its file name.
 *
 * There is no "none" choice: an unset field already means "walk the
 * chain" (the category's background, else the default, else the
 * gradient), and the field's Clear button is what puts a field back to
 * that.
 *
 * The picker is a control and nothing more: the value and the change
 * are props, so the field row keeps owning the draft, the save and
 * the clear.
 *
 * The labels carry the name of the field they belong to. The Focus
 * section shows one picker per field, and eleven pickers that all
 * say "Built-in background" are eleven pickers a screen reader
 * cannot tell apart.
 */
export function BackgroundPicker({ id, label, value, options, onChange }: BackgroundPickerProps) {
  // The image that failed to load. The preview is dropped for it, the
  // way the overlay drops a background that fails (ADR-044).
  const [failed, setFailed] = useState<string | null>(null);

  const builtin = options.find((option) => option.value === value);
  const custom = builtin ? "" : value;
  const isCustom = !builtin;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        {value && failed !== value ? (
          <img
            src={value}
            alt="Preview of the chosen background"
            className="size-12 shrink-0 rounded-lg object-cover"
            onError={() => setFailed(value)}
          />
        ) : null}

        <div className="min-w-0 flex-1">
          <Field>
            <FieldLabel htmlFor={id} className="sr-only">{`${label}, built-in background`}</FieldLabel>
            <Select
              value={builtin ? builtin.value : CUSTOM}
              onValueChange={(next) => {
                if (next === CUSTOM) {
                  // The user wants a URL of their own: the built-in goes,
                  // the URL field is theirs to fill.
                  if (builtin) onChange("");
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
                {options.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
                <SelectItem value={CUSTOM}>Custom URL</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>

      {isCustom ? (
        <Field>
          <FieldLabel htmlFor={`${id}-url`}>{`${label}, custom URL`}</FieldLabel>
          <Input
            id={`${id}-url`}
            type="text"
            placeholder="https://example.com/background.gif"
            value={custom}
            onChange={(event) => onChange(event.target.value)}
          />
        </Field>
      ) : null}
    </div>
  );
}
