import type { ConfigOption } from "@/api/types";
import { Label } from "@/components/ui/label";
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
 * The select cannot carry an empty value, so the silence has a name
 * of its own and the empty value is what the field stores.
 */
const NONE = "none";

export interface MusicPickerProps {
  /** The id of the control, so a label can point at it. */
  id: string;
  /** The label of the field the picker belongs to. */
  label: string;
  /** The current value: an app-relative path or an http(s) URL. */
  value: string;
  /** The tracks the catalogue offers. */
  options: ConfigOption[];
  /** The change: the value the user chose. */
  onChange: (value: string) => void;
}

/**
 * The control of a music field.
 *
 * One choice: the app's own tracks by name, or no track at all.
 * There is no custom URL field here: the value shape accepts a
 * remote URL, so a later source (a radio stream, a playlist) can be
 * stored without a new shape, but the picker does not offer one yet
 * (ADR-048).
 *
 * The picker is a control and nothing more: the value and the change
 * are props, so the field card keeps owning the draft, the save and
 * the clear.
 */
export function MusicPicker({ id, label, value, options, onChange }: MusicPickerProps) {
  const known = options.some((option) => option.value === value);
  // A stored track that is not in the catalogue keeps its own entry,
  // so the picker shows what is chosen instead of pretending the
  // account has chosen nothing.
  const choices = known || value === "" ? options : [...options, { value, label: value }];
  const selected = value === "" ? NONE : value;

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{`${label}, track`}</Label>
      <Select
        value={selected}
        onValueChange={(next) => onChange(next === NONE ? "" : next)}
      >
        <SelectTrigger id={id} className="w-full">
          <span className="min-w-0 truncate">
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent>
          {choices.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
          <SelectItem value={NONE}>None (silent)</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
