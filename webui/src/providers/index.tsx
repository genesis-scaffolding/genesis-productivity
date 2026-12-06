import type { ReactNode } from "react";

import { LayoutProvider } from "./layout-provider";
import { ThemeProvider } from "./theme-provider";
import { ToastProvider } from "./toast-provider";

/** Every app-global provider, composed once. */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <LayoutProvider>{children}</LayoutProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
