import { LayoutGrid, Table } from "lucide-react";

import { Button } from "@/components/ui/button";
import { viewModeLabel, type ViewChoice, type ViewMode } from "@/lib/view-mode";

export interface ViewModeButtonProps {
  /** The way the list is drawn now. */
  mode: ViewMode;
  /** The button is pressed. */
  onChange: (choice: ViewChoice) => void;
}

/**
 * The button that changes the way the list is drawn.
 *
 * One button, and it names the view it offers: a table offers the
 * cards, and the cards offer the table.
 *
 * The button is for the screens with the room for it. On a phone the
 * list is always the cards, so the button has nothing to offer there.
 */
export function ViewModeButton({ mode, onChange }: ViewModeButtonProps) {
  const other: ViewMode = mode === "table" ? "cards" : "table";
  const label = viewModeLabel(other);

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="hidden md:inline-flex"
      onClick={() => onChange(other)}
      aria-label={`Show the ${label.toLowerCase()}`}
    >
      {other === "table" ? (
        <Table aria-hidden="true" className="size-4" />
      ) : (
        <LayoutGrid aria-hidden="true" className="size-4" />
      )}
      {label}
    </Button>
  );
}
