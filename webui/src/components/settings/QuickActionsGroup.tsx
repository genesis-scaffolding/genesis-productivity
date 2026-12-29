import { ChevronDown, ChevronUp, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { QuickAction } from "@/lib/quick-actions";

/**
 * The chosen actions, in the order the tray shows them.
 *
 * This is the "In the quick menu" card of the quick actions tab. The
 * list is the account's own list: the actions in the order the reader
 * put them, with an order control on every row and a remove control
 * on every row. The order is the account's own everywhere: the card
 * draws the chosen order, the move buttons change it, and Save
 * writes it. The catalogue's order is not shown here, so the card
 * and the tray cannot disagree about the order (the round-3 plan's
 * defect 1).
 *
 * The rows are one line each: the icon, the label, the detail, the
 * controls at the row's own right edge. On a phone the detail is
 * dropped, because the row's room goes to the label and the controls
 * (docs/webui-mobile-first.md).
 */
export interface QuickActionsGroupProps {
  /** The chosen actions, in the chosen order. */
  chosen: ReadonlyArray<QuickAction>;
  /** Move one action up or down. */
  onMove: (token: string, delta: number) => void;
  /** Remove one action from the list. */
  onRemove: (token: string) => void;
  /** The icon of an action, drawn by the tab. */
  renderIcon: (action: QuickAction) => React.ReactNode;
}

export function QuickActionsGroup({
  chosen,
  onMove,
  onRemove,
  renderIcon,
}: QuickActionsGroupProps) {
  return (
    <div className="space-y-1">
      {chosen.map((action, index) => (
        <div
          key={action.token}
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/50"
        >
          {renderIcon(action)}
          <div className="min-w-0 flex-1">
            <p className="truncate text-body font-medium text-ink">{action.label}</p>
            <p className="hidden truncate text-label text-ink-muted sm:block">{action.detail}</p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Move ${action.label} up`}
              disabled={index === 0}
              onClick={() => onMove(action.token, -1)}
            >
              <ChevronUp aria-hidden="true" className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Move ${action.label} down`}
              disabled={index === chosen.length - 1}
              onClick={() => onMove(action.token, 1)}
            >
              <ChevronDown aria-hidden="true" className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${action.label}`}
              onClick={() => onRemove(action.token)}
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </div>
      ))}
      {chosen.length === 0 ? (
        <p className="px-2 py-1.5 text-body text-ink-muted">
          Nothing chosen yet. Add an action from the list next to this one.
        </p>
      ) : null}
    </div>
  );
}
