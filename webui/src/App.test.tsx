import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LayoutProvider } from "@/providers/layout-provider";
import { ThemeProvider } from "@/providers/theme-provider";
import { ToastProvider } from "@/providers/toast-provider";

import { App } from "./App";

/**
 * The shell.
 *
 * The frame is the app, and the frame never moves. On a phone the
 * visible area is smaller than the layout viewport (the browser's URL
 * bar takes the difference), so a frame sized to `100vh` is taller
 * than the screen: the document becomes scrollable by that
 * difference and the header slides out of view with it.
 *
 * So the frame is the visible area (`h-dvh`), it does not overflow it
 * (`overflow-hidden`), and the content column is the only scroller:
 * `min-h-0` lets it be smaller than its content inside the flex
 * column, and `overscroll-contain` stops the gesture at its end
 * instead of handing it to the document.
 */

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

/** The viewport is the desktop one: the media query matches. */
function stubDesktop() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("48rem"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function renderShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ username: "alice" })));
  stubDesktop();

  const { container } = render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        {/* The toast stack is above the router in the app
            (`AppProviders`), and the shell's bar raises a toast. */}
        <ToastProvider>
          <LayoutProvider>
            <MemoryRouter initialEntries={["/"]}>
              <Routes>
                <Route path="/" element={<App />}>
                  <Route index element={<div>the page</div>} />
                </Route>
              </Routes>
            </MemoryRouter>
          </LayoutProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );

  return container;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the app shell", () => {
  it("sizes the frame to the visible area and never lets it overflow", () => {
    const container = renderShell();
    const frame = container.firstElementChild as HTMLElement;

    expect(frame.className).toContain("h-dvh");
    expect(frame.className).toContain("overflow-hidden");
    expect(frame.className).not.toContain("h-full");
    expect(frame.className).not.toContain("min-h-screen");
  });

  it("makes the content column the only scroller", () => {
    const container = renderShell();
    const content = container.querySelector("main") as HTMLElement;

    expect(content.className).toContain("min-h-0");
    expect(content.className).toContain("overflow-y-auto");
    expect(content.className).toContain("overscroll-contain");
  });
});
