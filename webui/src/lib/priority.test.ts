import { describe, expect, it } from "vitest";

import { priorityBand, priorityLabel } from "./priority";

/**
 * The priority bands.
 *
 * A task's priority is 1 to 9, 9 the most urgent, and 5 is the
 * default. A number between 1 and 9 means nothing to read: the card
 * says the band.
 */
describe("the priority bands", () => {
  it("reads 7 and up as High", () => {
    expect(priorityBand(7)).toBe("high");
    expect(priorityBand(8)).toBe("high");
    expect(priorityBand(9)).toBe("high");
  });

  it("reads 4 to 6 as Medium", () => {
    expect(priorityBand(4)).toBe("medium");
    expect(priorityBand(5)).toBe("medium");
    expect(priorityBand(6)).toBe("medium");
  });

  it("reads 3 and down as Low", () => {
    expect(priorityBand(3)).toBe("low");
    expect(priorityBand(2)).toBe("low");
    expect(priorityBand(1)).toBe("low");
  });

  it("reads a missing priority as the default", () => {
    expect(priorityBand(null)).toBe("medium");
    expect(priorityBand(undefined)).toBe("medium");
  });

  it("names the band", () => {
    expect(priorityLabel(9)).toBe("High");
    expect(priorityLabel(5)).toBe("Medium");
    expect(priorityLabel(1)).toBe("Low");
  });
});
