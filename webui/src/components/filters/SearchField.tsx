import { Search } from "lucide-react";

import { Field, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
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
  /** The classes of the input's box. The input fills it. */
  inputClassName?: string;
}

/**
 * The search field of a list.
 *
 * The field is uncontrolled: the text belongs to the reader while they
 * type, and the URL owns the filter. The change is debounced, so a
 * filter is one URL and not one per keystroke.
 *
 * The box is the shadcn `InputGroup`: the icon is an addon of the
 * group, and the input is the group's own control.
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
        <InputGroup className={cn(inputClassName)}>
          <InputGroupAddon>
            <Search aria-hidden="true" className="size-4" />
          </InputGroupAddon>
          <InputGroupInput
            id={id}
            ref={inputRef}
            className="h-full"
            defaultValue={value}
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
          />
        </InputGroup>
      </Field>
    </div>
  );
}
