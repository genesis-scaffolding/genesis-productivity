import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface ConfirmDialogProps {
  /** The dialog is open. */
  open: boolean;
  /** The title. */
  title: string;
  /** The body: what is about to happen. */
  description: ReactNode;
  /** The label of the confirming button. */
  confirmLabel?: string;
  /** The label of the cancelling button. */
  cancelLabel?: string;
  /** The confirming button is the destructive one. */
  destructive?: boolean;
  /** The confirming button is busy. */
  busy?: boolean;
  /** The user confirmed. */
  onConfirm: () => void;
  /** The dialog was opened or closed. */
  onOpenChange: (open: boolean) => void;
}

/**
 * The one destructive-action confirmation.
 *
 * Every destructive action in the SPA asks first: a delete, a bulk
 * delete, a series cancellation. The dialog states the count, so the
 * user knows how many rows the action touches.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  destructive = true,
  busy = false,
  onConfirm,
  onOpenChange,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(DIALOG_BOUND, "sm:max-w-md")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div className="text-body text-ink-muted">{description}</div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Working..." : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
