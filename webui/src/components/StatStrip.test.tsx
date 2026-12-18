import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StatStrip } from "./StatStrip";

/**
 * The stat strip.
 *
 * A figure whose value is not known yet draws a placeholder, never a
 * zero: a zero is a number the browser invented (ADR-046).
 */
describe("the stat strip", () => {
  it("draws a placeholder and no number while the value is not known yet", () => {
    const view = render(
      <StatStrip
        figures={[{ label: "Assignments", value: 3, caption: "today or earlier", loading: true }]}
      />,
    );

    // The number is not drawn.
    expect(screen.queryByText("3")).toBeNull();
    expect(view.container.querySelector("[data-placeholder='stat-value']")).not.toBeNull();

    // The label and the caption stay: they are known.
    expect(screen.getByText("Assignments")).toBeInTheDocument();
    expect(screen.getByText("today or earlier")).toBeInTheDocument();
  });

  it("draws the number when the value is known", () => {
    const view = render(<StatStrip figures={[{ label: "Assignments", value: 3 }]} />);

    expect(screen.getByText("3")).toBeInTheDocument();
    expect(view.container.querySelector("[data-placeholder='stat-value']")).toBeNull();
  });
});
