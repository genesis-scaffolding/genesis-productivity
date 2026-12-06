/**
 * The markdown toolbar's string operations.
 *
 * Every toolbar action is a pure function on a text and a selection:
 * it returns the new text and the new selection. Nothing here knows
 * about React, so the actions are unit tested without a DOM.
 *
 * A pure module: no React, no provider.
 */

/** The actions of the markdown toolbar. */
export const MARKDOWN_ACTIONS = [
  "heading",
  "bold",
  "italic",
  "link",
  "bullet-list",
  "task-list",
  "code",
  "quote",
] as const;

export type MarkdownAction = (typeof MARKDOWN_ACTIONS)[number];

/** A range of the text: the caret is an empty range. */
export interface MarkdownRange {
  start: number;
  end: number;
}

/** The result of one toolbar action. */
export interface MarkdownEdit {
  /** The new text. */
  value: string;
  /** Where the caret goes after the action. */
  range: MarkdownRange;
}

const EMPTY: MarkdownRange = { start: 0, end: 0 };

/** Keep a range inside the text. */
function clamp(value: string, range: MarkdownRange): MarkdownRange {
  const start = Math.max(0, Math.min(range.start, value.length));
  const end = Math.max(start, Math.min(range.end, value.length));
  return { start, end };
}

/** Wrap the selection in two markers. */
function wrap(value: string, range: MarkdownRange, before: string, after: string): MarkdownEdit {
  const { start, end } = clamp(value, range);
  const selected = value.slice(start, end);
  const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
  return {
    value: next,
    range: { start: start + before.length, end: start + before.length + selected.length },
  };
}

/** Put a marker in front of every line of the selection. */
function prefixLines(value: string, range: MarkdownRange, prefix: string): MarkdownEdit {
  const { start, end } = clamp(value, range);
  const body = value.slice(start, end);
  const prefixed = body
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n");
  return {
    value: `${value.slice(0, start)}${prefixed}${value.slice(end)}`,
    range: { start, end: start + prefixed.length },
  };
}

/**
 * Apply one toolbar action.
 *
 * The eight actions are the ones that matter for a journal entry: a
 * heading, bold, italic, a link, a bullet list, a task list, code and
 * a quote. Each one acts on the selection; an empty selection is the
 * caret, and the action inserts its marker there.
 */
export function applyMarkdownAction(value: string, range: MarkdownRange, action: MarkdownAction): MarkdownEdit {
  const safe = clamp(value, range ?? EMPTY);

  switch (action) {
    case "heading":
      return prefixLines(value, safe, "## ");
    case "bold":
      return wrap(value, safe, "**", "**");
    case "italic":
      return wrap(value, safe, "*", "*");
    case "code":
      return wrap(value, safe, "`", "`");
    case "quote":
      return prefixLines(value, safe, "> ");
    case "bullet-list":
      return prefixLines(value, safe, "- ");
    case "task-list":
      return prefixLines(value, safe, "- [ ] ");
    case "link": {
      const { start, end } = safe;
      const selected = value.slice(start, end);
      if (selected === "") {
        // An empty selection becomes an empty link with the caret
        // between the brackets.
        const next = `${value.slice(0, start)}[](url)${value.slice(end)}`;
        return { value: next, range: { start: start + 1, end: start + 1 } };
      }
      const next = `${value.slice(0, start)}[${selected}](url)${value.slice(end)}`;
      return { value: next, range: { start: start + selected.length + 3, end: start + selected.length + 3 } };
    }
  }
}

/** The label of a toolbar action. */
export const MARKDOWN_ACTION_LABELS: Record<MarkdownAction, string> = {
  heading: "Heading",
  bold: "Bold",
  italic: "Italic",
  link: "Link",
  "bullet-list": "Bullet list",
  "task-list": "Task list",
  code: "Code",
  quote: "Quote",
};

/**
 * A plain-text excerpt of a markdown source.
 *
 * The list shows one line of the entry under its title, so the markers
 * are stripped and the whitespace is collapsed. It is an excerpt, not
 * a rendering: the entry itself is rendered by the `Markdown`
 * component.
 */
export function markdownExcerpt(content: string, maxLength = 160): string {
  const plain = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s{0,3}[-*+]\s+\[[ xX]\]\s+/gm, "")
    .replace(/^\s{0,3}[-*+]\s+/gm, "")
    .replace(/^\s{0,3}\d+\.\s+/gm, "")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength - 1).trimEnd()}…`;
}
