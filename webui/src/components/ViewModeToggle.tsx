import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  VIEW_CHOICES,
  viewChoiceDescription,
  viewChoiceLabel,
  type ViewChoice,
} from "@/lib/view-mode";

export interface ViewModeToggleProps {
  /** The choice the list is drawn with. */
  choice: ViewChoice;
  /** The choice changes. */
  onChange: (choice: ViewChoice) => void;
}

/**
 * The control that chooses the way a list is drawn.
 *
 * Three choices: the table, the cards, and the list's own mind. The
 * last one is the reader saying "the list decides": a table when the
 * table has the room for its columns, cards when it does not.
 */
export function ViewModeToggle({ choice, onChange }: ViewModeToggleProps) {
  return (
    <ToggleGroup
      type="single"
      value={choice}
      onValueChange={(value) => {
        if (value) onChange(value as ViewChoice);
      }}
      variant="outline"
      size="sm"
      aria-label="The way the list is drawn"
    >
      {VIEW_CHOICES.map((value) => (
        <ToggleGroupItem
          key={value}
          value={value}
          // The name says what the choice is, and then what it does:
          // a reader who cannot see the words still learns what the
          // button does.
          aria-label={`${viewChoiceLabel(value)}. ${viewChoiceDescription(value)}`}
          title={viewChoiceDescription(value)}
          className="px-2.5"
        >
          {viewChoiceLabel(value)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
