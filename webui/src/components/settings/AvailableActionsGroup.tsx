import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  quickActionKindLabel,
  type QuickAction,
  type QuickActionKind,
} from "@/lib/quick-actions";

/**
 * The actions the account can still add, grouped by kind.
 *
 * This is the "Available actions" card of the quick actions tab: the
 * catalogue minus the chosen ones. The catalogue's order decides the
 * order of the actions, and the kind only groups them, so a group
 * heading can say what the family is: "Create", "Sessions".
 *
 * The add button of every row is off at the cap, and the tab's count
 * line says why. The rows are one line each: the icon, the label,
 * the detail, the add control at the row's own right edge. On a
 * phone the detail is dropped.
 */
export interface AvailableActionsGroupProps {
  /** The catalogue minus the chosen, in the catalogue's order. */
  available: ReadonlyArray<QuickAction>;
  /** Add one action to the list. */
  onAdd: (token: string) => void;
  /** Whether the list is full, so the add buttons are off. */
  atCap: boolean;
  /** The icon of an action, drawn by the tab. */
  renderIcon: (action: QuickAction) => React.ReactNode;
}

/** The kinds in the order the groups are shown. */
const KIND_ORDER: ReadonlyArray<QuickActionKind> = ["create", "journal", "session"];

export function AvailableActionsGroup({
  available,
  onAdd,
  atCap,
  renderIcon,
}: AvailableActionsGroupProps) {
  const groups = KIND_ORDER.map((kind) => ({
    kind,
    label: quickActionKindLabel(kind),
    actions: available.filter((action) => action.kind === kind),
  })).filter((group) => group.actions.length > 0);

  if (groups.length === 0) {
    return (
      <p className="text-body text-ink-muted">
        Every action the app offers is already in the menu.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.kind}>
          <p className="px-2 pb-1 text-label font-semibold uppercase tracking-wide text-ink-muted">
            {group.label}
          </p>
          <div className="space-y-1">
            {group.actions.map((action) => (
              <div
                key={action.id}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/50"
              >
                {renderIcon(action)}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-medium text-ink">{action.label}</p>
                  <p className="hidden truncate text-label text-ink-muted sm:block">
                    {action.detail}
                  </p>
                </div>
                <div className="flex shrink-0 items-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Add ${action.label}`}
                    disabled={atCap}
                    onClick={() => onAdd(action.id)}
                  >
                    <Plus aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
