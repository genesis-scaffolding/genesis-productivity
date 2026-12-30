import type { ReactNode } from "react";

import { ChevronDown } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * One option of a menu button.
 *
 * The label is what the reader sees, and the icon, when there is one,
 * is the way the eye finds the option before the label is read. The
 * action is the page's own: the menu does not know what an option
 * does, it only runs it when the option is picked.
 */
export interface MenuButtonItem {
  /** The identity of the option. */
  id: string;
  /** What the option says. */
  label: string;
  /** The icon beside the label. */
  icon?: ReactNode;
  /** The option is picked. */
  onSelect: () => void;
}

export interface MenuButtonProps {
  /** What the trigger button says. */
  label: string;
  /** The icon on the trigger button, before the label. */
  icon?: ReactNode;
  /** The options, in the order they drop down. */
  items: MenuButtonItem[];
  /** The menu opens toward the left or the right edge of the trigger. */
  align?: "start" | "end";
  /** The button is busy: the menu does not open. */
  disabled?: boolean;
  /** The menu opened or closed. A caller that reads data for the
      menu items can fetch on open instead of on mount. */
  onOpenChange?: (open: boolean) => void;
  /** The button's own styling, for the caller's page. */
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
}

/**
 * A button that drops down a menu of options.
 *
 * The reader sees one button. Pressing it opens a small menu just
 * under it, animated in, and picking an option runs the option's own
 * action and closes the menu. The page supplies the options as data
 * (a label and an action), and the menu owns the rest: the trigger,
 * the open state, the animation, the way it closes.
 *
 * It is the shared home for a button whose one click would otherwise
 * be five: the focus page's start session, the journal page's new
 * entry. A page that wants a plain button keeps the Button; a page
 * whose button hides a choice uses this one.
 */
export function MenuButton({
  label,
  icon,
  items,
  align = "end",
  disabled,
  variant = "default",
  size,
  className,
  onOpenChange,
}: MenuButtonProps) {
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant={variant}
          size={size}
          disabled={disabled}
          className={cn("gap-1.5", className)}
        >
          {icon}
          <span className="min-w-0 truncate">{label}</span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-44">
        {items.map((item) => (
          <DropdownMenuItem key={item.id} onSelect={() => item.onSelect()}>
            {item.icon}
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
