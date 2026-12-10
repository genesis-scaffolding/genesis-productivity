import { cn } from "@/lib/utils";

/**
 * A switch.
 *
 * It says "on" or "off" about one thing, and the thing it is about
 * is named beside it. The app has a checkbox but no switch, and the
 * vendored primitives are not ours to change (ADR-037 section 5), so
 * the switch is here.
 */
export interface ListSwitchProps {
  /** The switch is on. */
  checked: boolean;
  /** The switch changes. */
  onCheckedChange: (checked: boolean) => void;
  /** The name of the thing the switch is about, for the screen reader. */
  label: string;
  /** The classes of the switch. */
  className?: string;
}

/**
 * A switch.
 */
export function ListSwitch({ checked, onCheckedChange, label, className }: ListSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent transition-colors",
        checked ? "bg-brand" : "bg-line",
        className,
      )}
      onClick={() => onCheckedChange(!checked)}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none block size-4.5 rounded-full bg-white shadow-sm transition-transform",
          checked ? "translate-x-6" : "translate-x-0.5",
        )}
      />
    </button>
  );
}
