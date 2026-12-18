import { useState } from "react";
import { X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * A tags input (ADR-048).
 *
 * A container renders the current tags as chips, each with a delete,
 * followed by a real text input. Typing a value and pressing Enter
 * (or a comma) commits it as a tag; Backspace on an empty input
 * removes the last tag. The component is controlled: an array in, an
 * array out.
 *
 * The behaviour follows the shadcn-vue tags-input; the mechanism is
 * the same, the implementation is React and the repo's own primitives
 * (Input, the chip style of the app).
 */
export interface TagsInputProps {
  /** The current tags. */
  tags: string[];
  /** The tags after the edit. */
  onChange: (tags: string[]) => void;
  /** The placeholder of the text input. */
  placeholder?: string;
  /** The label of the text input, for the accessible name. */
  ariaLabel?: string;
  /** The id of the text input, so a label can point at it. */
  id?: string;
  /** The input is disabled (the field is not editable). */
  disabled?: boolean;
}

/**
 * The tags input.
 *
 * A committed tag is trimmed and not empty; a duplicate is not
 * added. The text input keeps the draft between commits, so a
 * half-typed tag survives the Enter of the previous one.
 */
export function TagsInput({
  tags,
  onChange,
  placeholder = "Add a tag…",
  ariaLabel = "Add a tag",
  id,
  disabled = false,
}: TagsInputProps) {
  const [draft, setDraft] = useState("");

  function commit(value: string) {
    const trimmed = value.trim();
    if (trimmed === "" || tags.includes(trimmed)) {
      setDraft("");
      return;
    }
    onChange([...tags, trimmed]);
    setDraft("");
  }

  function remove(tag: string) {
    onChange(tags.filter((candidate) => candidate !== tag));
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commit(draft);
    } else if (event.key === "Backspace" && draft === "" && tags.length > 0) {
      event.preventDefault();
      remove(tags[tags.length - 1] as string);
    }
  }

  return (
    <div
      className={cn(
        "flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-[var(--radius-sm)] border border-line bg-panel px-2 py-1.5",
        disabled && "pointer-events-none opacity-50",
      )}
    >
      {tags.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-panel-muted px-1.5 py-0.5 text-body text-ink"
        >
          {tag}
          <button
            type="button"
            aria-label={`Remove tag ${tag}`}
            onClick={() => remove(tag)}
            className="text-ink-muted hover:text-ink"
          >
            <X aria-hidden="true" className="size-3" />
          </button>
        </span>
      ))}
      <Input
        id={id}
        value={draft}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => commit(draft)}
        className="h-6 min-w-24 flex-1 border-0 bg-transparent p-0 text-body focus-visible:ring-0"
      />
    </div>
  );
}