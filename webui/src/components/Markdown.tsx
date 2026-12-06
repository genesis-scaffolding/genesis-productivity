import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "@/lib/utils";

export interface MarkdownProps {
  /** The markdown source. */
  content: string;
  /** The class of the wrapper. */
  className?: string;
}

/**
 * The markdown renderer.
 *
 * The renderer is `react-markdown` with `remark-gfm`, so the tables,
 * the strikethrough and the task lists render as they do on GitHub.
 *
 * It renders markdown to React elements: the raw HTML in the source
 * is shown as text and never injected into the page. That is what
 * keeps the app inside the strict Content-Security-Policy
 * (`script-src 'self'`, no `unsafe-inline`), and it is also why no
 * `dangerouslySetInnerHTML` appears anywhere in the SPA.
 *
 * The component is shared: the journal entry, the profile and the
 * life story all render their markdown through it.
 */
export function Markdown({ content, className }: MarkdownProps) {
  return (
    <div className={cn("markdown-body", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}
