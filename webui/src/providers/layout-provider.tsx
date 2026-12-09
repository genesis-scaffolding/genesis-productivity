import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

interface LayoutContextValue {
  /** The desktop rail is collapsed to icons. */
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  /** The mobile drawer is open. */
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
  /**
   * A selection is not empty, so the bulk bar owns the bottom.
   *
   * The shell has to know: the phone's navigation bar and the bulk
   * bar are both at the bottom, and two bars in the same place is one
   * bar on top of the other. The shell state decides which one it is.
   */
  bulkSelectionActive: boolean;
  setBulkSelectionActive: (active: boolean) => void;
  /**
   * A focus session is running, so the clock is at the top.
   *
   * The shell has to know: the clock floats over the content, and
   * the content needs room under it so the page's own title is not
   * behind it.
   */
  focusPillVisible: boolean;
  setFocusPillVisible: (visible: boolean) => void;
}

const LayoutContext = createContext<LayoutContextValue | null>(null);

/** The app shell state: the collapsed rail and the open mobile drawer. */
export function LayoutProvider({ children }: { children: ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [bulkSelectionActive, setBulkSelectionActive] = useState(false);
  const [focusPillVisible, setFocusPillVisible] = useState(false);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((value) => !value);
  }, []);

  const value = useMemo(
    () => ({
      sidebarCollapsed,
      toggleSidebar,
      mobileNavOpen,
      setMobileNavOpen,
      bulkSelectionActive,
      setBulkSelectionActive,
      focusPillVisible,
      setFocusPillVisible,
    }),
    [bulkSelectionActive, focusPillVisible, mobileNavOpen, sidebarCollapsed, toggleSidebar],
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
