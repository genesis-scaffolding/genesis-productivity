import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

interface LayoutContextValue {
  /** The desktop rail is collapsed to icons. */
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  /** The mobile drawer is open. */
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
}

const LayoutContext = createContext<LayoutContextValue | null>(null);

/** The app shell state: the collapsed rail and the open mobile drawer. */
export function LayoutProvider({ children }: { children: ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((value) => !value);
  }, []);

  const value = useMemo(
    () => ({ sidebarCollapsed, toggleSidebar, mobileNavOpen, setMobileNavOpen }),
    [mobileNavOpen, sidebarCollapsed, toggleSidebar],
  );

  return <LayoutContext.Provider value={value}>{children}</LayoutContext.Provider>;
}

/** The app shell state. Must be called inside a `LayoutProvider`. */
export function useLayout(): LayoutContextValue {
  const context = useContext(LayoutContext);
  if (!context) {
    throw new Error("useLayout must be used inside a LayoutProvider");
  }
  return context;
}
