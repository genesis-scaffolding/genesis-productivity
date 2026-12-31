import { Outlet } from "react-router-dom";

import { cn } from "./lib/utils";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { MobileBar } from "./components/MobileBar";
import { MobileFocusPill } from "./components/MobileFocusPill";
import { MobileNav } from "./components/MobileNav";
import { FocusNotifications } from "./components/FocusNotifications";
import { FocusSessionEnder } from "./components/FocusSessionEnder";
import { OfflineBanner } from "./components/OfflineBanner";
import { PageContainer } from "./components/PageContainer";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { useLayout } from "./providers/layout-provider";

/**
 * The shell.
 *
 * The frame is the app: it is exactly the visible area (`h-dvh`, not
 * `100vh`, which is the large viewport and is taller than the screen
 * on a phone), it never overflows it (`overflow-hidden`), and the
 * gesture at its edge does not chain to the document
 * (`overscroll-none`).
 *
 * The content column is the only scroller: `min-h-0` lets it be
 * smaller than its content inside the flex column, and
 * `overscroll-contain` stops the gesture at its end instead of
 * handing it to the document, which would move the frame.
 *
 * **The frame never scrolls, in either direction, and the content
 * column never scrolls sideways.** A wide element inside the column
 * keeps the width it needs and scrolls sideways in its own area
 * instead: the task table is the one that does it today. ADR-039
 * decides where a scrollbar is allowed to be.
 */
export function App() {
  const { sidebarCollapsed, toggleSidebar, bulkSelectionActive, focusPillVisible } = useLayout();

  return (
    <div className="flex h-dvh overflow-hidden overscroll-none bg-canvas">
      <Sidebar collapsed={sidebarCollapsed} onToggle={toggleSidebar} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        {/* The outbox banner (ADR-060 D3): renders only while a
            write is waiting to sync. */}
        <OfflineBanner />
        {/* The bottom inset is the floating bar's room. The bar
            floats over the content, so the content column has to end
            far enough below the last row that the bar never hides
            it. ADR-039: the frame still never scrolls.
            A selection bar is taller than the navigation pill, so
            the inset grows while one is up - on the desktop too,
            where the bulk bar would otherwise cover the last row of
            a list. */}
        <main
          className={cn(
            "min-h-0 flex-1 overflow-y-auto overscroll-contain",
            // The insets move with the bars: the clock comes down over
            // the content and the content makes room for it as it
            // arrives.
            "transition-[padding] duration-300 ease-out motion-reduce:transition-none",
            bulkSelectionActive ? "pb-36 lg:pb-16" : "pb-28 lg:pb-0",
            // The focus clock floats over the top of the content, so
            // the content needs room under it: the page's own title
            // is the first thing there, and it must not be behind the
            // clock. The inset follows the clock, so it grows and
            // shrinks with it.
            focusPillVisible ? "pt-12 lg:pt-0" : "",
          )}
        >
          <PageContainer>
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </PageContainer>
        </main>
      </div>
      <MobileNav />
      <MobileBar />
      <MobileFocusPill />
      {/* The browser notifications of the focus sessions (ADR-054):
          the shell is where the running-session poll runs, so the
          hook observes the poll here and the two triggers fire on
          every route. It renders nothing. */}
      <FocusNotifications />
      {/* The eager end (ADR-061): the shell is where the
          running-session poll runs, so the detector ticks here and
          ends a countdown at its due, on every route. It renders
          nothing. */}
      <FocusSessionEnder />
    </div>
  );
}
