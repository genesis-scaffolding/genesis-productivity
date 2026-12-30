import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

/**
 * The pointer capture shim.
 *
 * jsdom does not implement the pointer capture API, and Radix's
 * select calls it when it opens. Without the shim, opening a select
 * in a test throws.
 */
if (typeof Element !== "undefined") {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  // Radix scrolls the selected item into view when the list opens.
  Element.prototype.scrollIntoView ??= () => {};
}

/**
 * The resize observer shim.
 *
 * jsdom does not implement the ResizeObserver API, and Radix's
 * checkbox measures its own box when it sits inside a form (the
 * hidden input it keeps in step with the button). Without the shim,
 * a form that carries a checkbox throws when it mounts.
 */
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

afterEach(() => {
  cleanup();
});
