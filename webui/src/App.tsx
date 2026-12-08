import { Outlet } from "react-router-dom";

import { ErrorBoundary } from "./components/ErrorBoundary";
import { MobileNav } from "./components/MobileNav";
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
  const { sidebarCollapsed, toggleSidebar } = useLayout();

  return (
    <div className="flex h-dvh overflow-hidden overscroll-none bg-canvas">
      <Sidebar collapsed={sidebarCollapsed} onToggle={toggleSidebar} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <PageContainer>
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </PageContainer>
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
