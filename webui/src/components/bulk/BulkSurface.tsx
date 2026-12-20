import type { ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { MD_UP, useMediaQuery } from "@/hooks/use-media-query";

/**
 * The chrome of a bulk action surface.
 *
 * It is one component with two placements: a bottom sheet on the
 * phone and a centred dialog on the desktop. The placement is
 * decided by the viewport (`useMediaQuery(MD_UP)`), the same way the
 * calendar page picks its layout.
 *
 * The surface is presentational. It draws the header, the scrolling
 * body and the footer; the content is the list's own: the action
 * menu, the choices of the action and the apply button (ADR-050).
 */
export interface BulkSurfaceProps {
  /** The surface is open. */
  open: boolean;
  /** The surface was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The title of the step. */
  title: string;
  /** The line under the title: what the action reaches. */
  subtitle?: string;
  /** The back action, when the surface is in a step and not in the menu. */
  back?: ReactNode;
  /** The content of the step. */
  children: ReactNode;
  /** The footer: the buttons that send and cancel. */
  footer: ReactNode;
}

/**
 * The bulk action surface.
 *
 * The phone's surface is a bottom sheet. It reaches the bottom of
 * the phone, so its last row clears the home indicator: the
 * indicator is not the app's, and a button under it is a button that
 * cannot be pressed.
 *
 * The desktop's surface is a centred dialog: the same surface, the
 * same steps and the same payloads; only the placement is
 * different.
 */
export function BulkSurface({
  open,
  onOpenChange,
  title,
  subtitle,
  back,
  children,
  footer,
}: BulkSurfaceProps) {
  const isDesktop = useMediaQuery(MD_UP);

  const body = <div className="min-h-0 max-h-[60vh] flex-1 overflow-y-auto px-4 py-3">{children}</div>;

  const footerRow = (
    <div className="flex flex-col gap-2 border-t border-line p-4 md:flex-row md:justify-end">{footer}</div>
  );

  if (!isDesktop) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" className="max-h-[85vh] gap-0 rounded-t-2xl pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <SheetHeader className="gap-1 border-b border-line p-4">
            <div className="flex items-center gap-2">
              {back}
              <SheetTitle className="min-w-0 flex-1 truncate">{title}</SheetTitle>
            </div>
            {subtitle ? (
              <SheetDescription className="text-label text-ink-muted">{subtitle}</SheetDescription>
            ) : null}
          </SheetHeader>
          {body}
          {footerRow}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-md">
        <DialogHeader className="gap-1 border-b border-line p-4">
          <div className="flex items-center gap-2">
            {back}
            <DialogTitle className="min-w-0 flex-1 truncate">{title}</DialogTitle>
          </div>
          {subtitle ? (
            <DialogDescription className="text-label text-ink-muted">{subtitle}</DialogDescription>
          ) : null}
        </DialogHeader>
        {body}
        {footerRow}
      </DialogContent>
    </Dialog>
  );
}
