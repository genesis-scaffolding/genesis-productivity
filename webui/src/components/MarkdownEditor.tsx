import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Bold, Code, Heading2, Italic, Link, List, ListChecks, Quote } from "lucide-react";

import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { applyMarkdownAction, type MarkdownAction, type MarkdownRange } from "@/lib/markdown";
import { cn } from "@/lib/utils";

export interface MarkdownEditorProps {
  /** The markdown the editor starts with. */
  initialValue?: string;
  /** Called with the new markdown on every change. */
  onChange?: (value: string) => void;
  /** The placeholder of the write pane. */
  placeholder?: string;
  /** The accessible name of the write pane. */
  label?: string;
  /** The id of the textarea. */
  id?: string;
  /** The number of visible rows of the write pane. */
  rows?: number;
}

/** The toolbar: the eight actions that matter for a journal entry. */
const TOOLBAR: Array<{ action: MarkdownAction; label: string; icon: typeof Bold }> = [
  { action: "heading", label: "Heading", icon: Heading2 },
  { action: "bold", label: "Bold", icon: Bold },
  { action: "italic", label: "Italic", icon: Italic },
  { action: "link", label: "Link", icon: Link },
  { action: "bullet-list", label: "Bullet list", icon: List },
  { action: "task-list", label: "Task list", icon: ListChecks },
  { action: "code", label: "Code", icon: Code },
  { action: "quote", label: "Quote", icon: Quote },
];

/** The two panes of the editor. */
type Pane = "write" | "preview";

/**
 * The markdown editor.
 *
 * A write pane, a preview pane and a toolbar. Below `sm` the editor is
 * a segmented "Write / Preview" toggle and one pane is shown at a
 * time; from `lg` up it is a two-pane split.
 *
 * **The draft lives here.** It is a `useState` inside this component:
 * never in a provider, never in the URL, never in the query cache. So
 * the draft survives a tab switch (the component stays mounted) and it
 * does not survive a route change (the component is unmounted).
 *
 * The component is shared. It knows nothing about the journal: it
 * takes a value and reports a value, so the profile editor, the life
 * story editor and the onboarding step can all use it.
 */
export function MarkdownEditor({
  initialValue = "",
  onChange,
  placeholder,
  label = "Markdown",
  id,
  rows = 16,
}: MarkdownEditorProps) {
  const [draft, setDraft] = useState(initialValue);
  const [pane, setPane] = useState<Pane>("write");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingRange = useRef<MarkdownRange | null>(null);
  const lastInitial = useRef(initialValue);

  // A new value from the outside (another entry, a saved draft) wins.
  // The user's own typing does not: the value the owner holds is the
  // one the editor started with, so it does not change while the user
  // types.
  useEffect(() => {
    if (initialValue === lastInitial.current) return;
    lastInitial.current = initialValue;
    setDraft(initialValue);
  }, [initialValue]);

  // The caret goes back where the toolbar action put it, after the
  // new text is in the DOM.
  useLayoutEffect(() => {
    const range = pendingRange.current;
    const textarea = textareaRef.current;
    if (!range || !textarea) return;
    pendingRange.current = null;
    textarea.focus();
    textarea.setSelectionRange(range.start, range.end);
  }, [draft]);

  function update(next: string) {
    setDraft(next);
    onChange?.(next);
  }

  function runAction(action: MarkdownAction) {
    const textarea = textareaRef.current;
    const range: MarkdownRange = textarea
      ? { start: textarea.selectionStart, end: textarea.selectionEnd }
      : { start: draft.length, end: draft.length };
    const edit = applyMarkdownAction(draft, range, action);
    pendingRange.current = edit.range;
    update(edit.value);
  }

  return (
    <div className="space-y-2">
      <div
        role="toolbar"
        aria-label="Markdown formatting"
        className="flex flex-wrap items-center gap-1"
      >
        {TOOLBAR.map(({ action, label: actionLabel, icon: Icon }) => (
          <Button
            key={action}
            type="button"
            size="sm"
            variant="ghost"
            aria-label={actionLabel}
            title={actionLabel}
            onClick={() => runAction(action)}
          >
            <Icon aria-hidden="true" className="size-4" />
          </Button>
        ))}
      </div>

      <div className="flex items-center gap-1 lg:hidden" role="group" aria-label="The editor panes">
        <Button
          type="button"
          size="sm"
          variant={pane === "write" ? "default" : "outline"}
          aria-pressed={pane === "write"}
          onClick={() => setPane("write")}
        >
          Write
        </Button>
        <Button
          type="button"
          size="sm"
          variant={pane === "preview" ? "default" : "outline"}
          aria-pressed={pane === "preview"}
          onClick={() => setPane("preview")}
        >
          Preview
        </Button>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className={cn("space-y-2", pane === "write" ? "block" : "hidden", "lg:block")}>
          <Textarea
            id={id}
            ref={textareaRef}
            aria-label={label}
            rows={rows}
            value={draft}
            placeholder={placeholder}
            onChange={(event) => update(event.target.value)}
          />
        </div>
        <div className={cn("space-y-2", pane === "preview" ? "block" : "hidden", "lg:block")}>
          <div className="rounded-lg border border-line bg-panel-muted/40 px-3 py-2">
            <Markdown content={draft} />
          </div>
        </div>
      </div>
    </div>
  );
}
