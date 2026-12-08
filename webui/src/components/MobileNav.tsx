import { useLayout } from "@/providers/layout-provider";
import { NavList } from "./NavList";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";

/**
 * The mobile drawer.
 *
 * It is the same nav as the desktop rail, in a shadcn sheet. The open state
 * lives in the layout provider, because the trigger is in the top bar and
 * the drawer is in a different part of the tree.
 */
export function MobileNav() {
  const { mobileNavOpen, setMobileNavOpen } = useLayout();

  return (
    <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
      <SheetContent side="left" className="gap-0 p-0">
        <SheetHeader className="border-b border-line px-4 py-3">
          <SheetTitle className="px-8 text-body font-semibold text-ink">Genesis Productivity</SheetTitle>
        </SheetHeader>
        <NavList onNavigate={() => setMobileNavOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
