import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, Info, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

export type ToastTone = "info" | "success" | "danger";

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  push: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_STYLES: Record<ToastTone, string> = {
  info: "border-line text-ink",
  success: "border-success/40 text-success",
  danger: "border-danger/40 text-danger",
};

const TONE_ICONS = {
  info: Info,
  success: CheckCircle2,
  danger: XCircle,
} satisfies Record<ToastTone, typeof Info>;

const DISMISS_AFTER_MS = 4000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Array<Toast>>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (message: string, tone: ToastTone = "info") => {
      const id = nextId.current;
      nextId.current += 1;
      setToasts((current) => [...current, { id, message, tone }]);
      window.setTimeout(() => dismiss(id), DISMISS_AFTER_MS);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        // The toast stack lives above every overlay.
        //
        // The overlays in the app (the sheet, the dialog, the menu)
        // are all at `z-50`, and the toast was at `z-50` too. The
        // sheet's portal is appended to the body after the toast's,
        // so the sheet painted over the toast: an error raised
        // inside a panel was a toast under the panel, where the
        // reader could not see it. One step above the vendored
        // ceiling is the toast's place.
        <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
          {toasts.map((toast) => {
            const Icon = TONE_ICONS[toast.tone];
            return (
              <div
                key={toast.id}
                role="status"
                className={cn(
                  "pointer-events-auto flex items-start gap-2 rounded-[var(--radius)] border bg-panel px-3 py-2 shadow-lg",
                  TONE_STYLES[toast.tone],
                )}
              >
                <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <p className="text-body text-ink">{toast.message}</p>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

/** Push a toast. Must be called inside a `ToastProvider`. */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside a ToastProvider");
  }
  return context;
}
