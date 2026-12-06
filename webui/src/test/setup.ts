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

afterEach(() => {
  cleanup();
});
