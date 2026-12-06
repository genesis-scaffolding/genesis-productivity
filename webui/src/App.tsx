import { Outlet } from "react-router-dom";

import { ErrorBoundary } from "./components/ErrorBoundary";
import { MobileNav } from "./components/MobileNav";
import { PageContainer } from "./components/PageContainer";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { useLayout } from "./providers/layout-provider";

export function App() {
  const { sidebarCollapsed, toggleSidebar } = useLayout();

  return (
    <div className="flex h-full min-h-screen bg-canvas">
      <Sidebar collapsed={sidebarCollapsed} onToggle={toggleSidebar} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="flex-1 overflow-y-auto">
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
