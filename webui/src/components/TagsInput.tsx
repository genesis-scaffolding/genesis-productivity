import { useId, useMemo, useState } from "react";
import { X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { BACKLOG_STATE_TAG_PREFIX } from "@/lib/backlogState";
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
 * With a vocabulary (`suggestions`), the input also offers the
 * matching tags in a dropdown under the field: the arrow keys move
 * through them, Enter commits the highlighted one, Escape closes the
 * list. Without a vocabulary the widget behaves exactly as it always
 * did, so the forms that use it need no change.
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
  /**
   * The vocabulary the input suggests from.
   *
   * Absent means no dropdown: the widget behaves exactly as it does
   * today (type and commit, no suggestions). Present means the
   * input offers the matching tags as the reader types.
   */
  suggestions?: string[];
  /**
   * Only the suggested tags may be committed.
   *
   * The default is true, which is the free-form behaviour of today:
   * a draft that is not in the vocabulary is committed as a new tag.
   * When it is false, a draft that matches no suggestion is refused
   * and the dropdown says so.
   */
  allowFreeform?: boolean;
}

/** The heading of the group of the state tags. */
const STATE_GROUP = "State";

/** The heading of the group of the free-form tags. */
const TAGS_GROUP = "Tags";

/** What the dropdown says when the draft matches nothing. */
const NO_MATCH = "No tag matches";

/**
 * The tags input.
 *
 * A committed tag is trimmed and not empty; a duplicate is not
 * added. The draft does not survive a commit: the commit clears it,
 * so a half-typed tag does not become a tag of its own.
 *
 * With a vocabulary, the dropdown is a plain element under the
 * field, not a portal: a portal would put the list outside the
 * layer of the panel that holds the field, and the panel would read
 * the reader's pick as a press outside itself and close under the
 * finger.
 */
export function TagsInput({
  tags,
  onChange,
  placeholder = "Add a tag…",
  ariaLabel = "Add a tag",
  id,
  disabled = false,
  suggestions,
  allowFreeform = true,
}: TagsInputProps) {
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const listboxId = useId();

  // Without a vocabulary the widget is the widget of today: a plain
  // text input, no dropdown, no roles.
  const hasVocabulary = suggestions !== undefined;
  const vocabulary = useMemo(() => suggestions ?? [], [suggestions]);

  // The matching list: the suggestions that contain the draft, minus
  // the ones that are committed already. The order is the
  // vocabulary's order.
  const matches = useMemo(() => {
    const needle = draft.trim().toLowerCase();
    if (needle === "") return [];
    return vocabulary.filter(
      (candidate) =>
        candidate.toLowerCase().includes(needle) && !tags.includes(candidate),
    );
  }, [vocabulary, draft, tags]);

  // The groups: the state tags first, the free tags after them. The
  // `state:` convention belongs to the SPA (ADR-048), so the
  // grouping is the SPA's business. A group with no member is not
  // drawn.
  const groups = useMemo(() => {
    const states = matches.filter((tag) => tag.startsWith(BACKLOG_STATE_TAG_PREFIX));
    const rest = matches.filter((tag) => !tag.startsWith(BACKLOG_STATE_TAG_PREFIX));
    const drawn: Array<{ label: string; items: Array<{ tag: string; index: number }> }> = [];
    let index = 0;
    const push = (label: string, items: string[]) => {
      if (items.length === 0) return;
      drawn.push({ label, items: items.map((tag) => ({ tag, index: index++ })) });
    };
    push(STATE_GROUP, states);
    push(TAGS_GROUP, rest);
    return drawn;
  }, [matches]);

  // The list the keyboard walks: the groups, in the order they are
  // drawn.
  const options = useMemo(() => groups.flatMap((group) => group.items.map((item) => item.tag)), [groups]);

  // The dropdown is open while the reader is in the field and the
  // draft says something. A select-only field opens even when
  // nothing matches: it has to say so.
  const open =
    hasVocabulary &&
    focused &&
    !dismissed &&
    draft.trim() !== "" &&
    (options.length > 0 || !allowFreeform);

  function optionId(index: number): string {
    return `${listboxId}-option-${index}`;
  }

  function closeDropdown() {
    setDismissed(true);
    setHighlight(-1);
  }

  function addTag(value: string) {
    if (!tags.includes(value)) onChange([...tags, value]);
    setDraft("");
    closeDropdown();
  }

  /**
   * The commit rule, in one place.
   *
   * Free-form: the trimmed value is committed unless it is empty or
   * already a tag. Select-only: only a tag of the vocabulary is
   * committed, and it is committed with the vocabulary's own
   * spelling, so the filter sends the tag the API knows.
   */
  function commit(value: string) {
    const trimmed = value.trim();
    if (trimmed === "") {
      setDraft("");
      closeDropdown();
      return;
    }
    if (!allowFreeform) {
      const match = vocabulary.find((candidate) => candidate.toLowerCase() === trimmed.toLowerCase());
      if (match === undefined) {
        // The draft matches nothing: it is refused and kept, so the
        // reader can fix it.
        return;
      }
      addTag(match);
      return;
    }
    if (tags.includes(trimmed)) {
      setDraft("");
      closeDropdown();
      return;
    }
    addTag(trimmed);
  }

  function remove(tag: string) {
    onChange(tags.filter((candidate) => candidate !== tag));
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && options.length > 0) {
      event.preventDefault();
      setHighlight((current) => Math.min(current + 1, options.length - 1));
      return;
    }
    if (event.key === "ArrowUp" && options.length > 0) {
      event.preventDefault();
      setHighlight((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const highlighted = options[highlight];
      commit(highlighted ?? draft);
      return;
    }
    if (event.key === ",") {
      event.preventDefault();
      commit(draft);
      return;
    }
    if (event.key === "Escape") {
      if (!open) return;
      event.preventDefault();
      closeDropdown();
      return;
    }
    if (event.key === "Backspace" && draft === "" && tags.length > 0) {
      event.preventDefault();
      remove(tags[tags.length - 1] as string);
    }
  }

  return (
    <div
      className={cn(
        "relative flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-[var(--radius-sm)] border border-line bg-panel px-2 py-1.5",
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
        role={hasVocabulary ? "combobox" : undefined}
        aria-expanded={hasVocabulary ? open : undefined}
        aria-controls={hasVocabulary ? listboxId : undefined}
        aria-autocomplete={hasVocabulary ? "list" : undefined}
        aria-activedescendant={hasVocabulary && highlight >= 0 ? optionId(highlight) : undefined}
        onChange={(event) => {
          setDraft(event.target.value);
          // Typing changes the list, so the highlight is dropped.
          setHighlight(-1);
          setDismissed(false);
        }}
        onFocus={() => {
          setFocused(true);
          setDismissed(false);
        }}
        onBlur={() => {
          setFocused(false);
          closeDropdown();
          commit(draft);
        }}
        onKeyDown={handleKeyDown}
        className="h-6 min-w-24 flex-1 border-0 bg-transparent p-0 text-body focus-visible:ring-0"
      />
      {open ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label="The tags that match"
          className="absolute top-full right-0 left-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-[var(--radius-sm)] border border-line bg-panel shadow-lg"
        >
          {options.length === 0 ? (
            <p className="px-2 py-1.5 text-body text-ink-muted">{NO_MATCH}</p>
          ) : (
            groups.map((group) => (
              <div key={group.label} role="group" aria-label={group.label}>
                <p className="px-2 pt-1.5 pb-1 text-label font-semibold tracking-wide text-ink-muted uppercase">
                  {group.label}
                </p>
                {group.items.map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    id={optionId(item.index)}
                    role="option"
                    aria-selected={item.index === highlight}
                    // The focus stays in the input, so the blur does
                    // not commit the draft before the click lands.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => commit(item.tag)}
                    className={cn(
                      "block w-full px-2 py-1.5 text-left text-body",
                      item.index === highlight ? "bg-panel-muted text-ink" : "text-ink-muted",
                    )}
                  >
                    {item.tag}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
