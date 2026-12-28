import { Search } from "lucide-react";

import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useSearchField } from "@/hooks/use-search-field";
import { cn } from "@/lib/utils";

export interface SearchFieldProps {
  /** The id of the input. */
  id: string;
  /** The label of the field. */
  label?: string;
  /** The label is for the screen reader alone. */
  hideLabel?: boolean;
  /** The value the field holds now. */
  value: string;
  /** The value changes. It is called after the debounce. */
  onCommit: (value: string) => void;
  /** The placeholder of the field. */
  placeholder?: string;
  /** The classes of the field's box. */
  className?: string;
  /** The classes of the input. */
  inputClassName?: string;
}

/**
 * The search field of a list.
 *
 * The field is uncontrolled: the text belongs to the reader while they
 * type, and the URL owns the filter. The change is debounced, so a
 * filter is one URL and not one per keystroke.
 */
export function SearchField({
  id,
  label = "Search",
  hideLabel = false,
  value,
  onCommit,
  placeholder,
  className,
  inputClassName,
}: SearchFieldProps) {
  const { inputRef, onChange } = useSearchField({ value, onCommit });

  return (
    <div className={cn("min-w-0 flex-1", className)}>
      <Field>
        <FieldLabel htmlFor={id} className={hideLabel ? "sr-only" : undefined}>
          {label}
        </FieldLabel>
        <div className="relative">
          <Search aria-hidden="true" className="absolute top-2.5 left-2.5 size-4 text-ink-muted" />
          <Input
            id={id}
            ref={inputRef}
            className={cn("pl-8", inputClassName)}
            defaultValue={value}
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      </Field>
    </div>
  );
}
