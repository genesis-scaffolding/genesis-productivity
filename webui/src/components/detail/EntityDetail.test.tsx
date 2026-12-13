import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { EntityDetail } from "./EntityDetail";

/**
 * The shared detail frame.
 *
 * The contract is small on purpose: a title, the actions, the facts,
 * the entity's own words, the sections and the way back. The frame
 * owns the layout and nothing else, so these are the things it must
 * get right.
 */

function renderDetail(props: Partial<Parameters<typeof EntityDetail>[0]> = {}) {
  return render(
    <MemoryRouter>
      <EntityDetail title="Pay the rent" backTo="/tasks" {...props} />
    </MemoryRouter>,
  );
}

describe("the shared detail", () => {
  it("draws the title", () => {
    renderDetail();

    expect(screen.getByRole("heading", { name: "Pay the rent" })).toBeInTheDocument();
  });

  it("draws the fact that has something to say", () => {
    renderDetail({
      properties: [
        { id: "project", label: "Project", value: "Personal" },
        { id: "assigned", label: "Assigned", value: "Dec 13" },
      ],
    });

    expect(screen.getByText("Project")).toBeInTheDocument();
    expect(screen.getByText("Personal")).toBeInTheDocument();
    expect(screen.getByText("Assigned")).toBeInTheDocument();
  });

  it("draws no row for the fact that has nothing to say", () => {
    // An em dash is not a fact, and a list of em dashes is the noise
    // the detail page is being restructured to remove.
    renderDetail({
      properties: [
        { id: "project", label: "Project", value: "Personal" },
        { id: "assigned", label: "Assigned", value: null },
        { id: "deadline", label: "Deadline", value: "" },
      ],
    });

    expect(screen.getByText("Project")).toBeInTheDocument();
    expect(screen.queryByText("Assigned")).toBeNull();
    expect(screen.queryByText("Deadline")).toBeNull();
  });

  it("draws the facts without a box around them", () => {
    renderDetail({ properties: [{ id: "project", label: "Project", value: "Personal" }] });

    // The facts are read, not scanned: a border around them is the
    // noise the detail page is being restructured to remove.
    const list = screen.getByText("Project").closest("dl");
    expect(list?.className).not.toContain("border");
    expect(list?.className).not.toContain("bg-panel");
  });

  it("draws the section's heading and its content", () => {
    renderDetail({
      sections: [
        {
          id: "journal",
          title: "Journal entries",
          content: <p>The rent is paid</p>,
        },
      ],
    });

    expect(screen.getByRole("heading", { name: "Journal entries" })).toBeInTheDocument();
    expect(screen.getByText("The rent is paid")).toBeInTheDocument();
  });

  it("draws the section as a card, so the unit reads as one", () => {
    renderDetail({
      sections: [
        {
          id: "journal",
          title: "Journal entries",
          content: <p>The rent is paid</p>,
        },
      ],
    });

    // The heading and the body it holds are one unit: a table or a
    // list inside a card reads as one thing.
    const section = screen.getByRole("heading", { name: "Journal entries" }).closest("section");
    expect(section?.className).toContain("border");
    expect(section?.className).toContain("bg-panel");
  });

  it("draws the section's own action beside its heading", () => {
    renderDetail({
      sections: [
        {
          id: "journal",
          title: "Journal entries",
          content: <p>The rent is paid</p>,
          action: <button type="button">Add journal entry</button>,
        },
      ],
    });

    expect(screen.getByRole("button", { name: "Add journal entry" })).toBeInTheDocument();
  });

  it("draws the facts before the entity's own words, and the words before the sections", () => {
    renderDetail({
      properties: [{ id: "project", label: "Project", value: "Personal" }],
      description: <p>The rent is due</p>,
      sections: [{ id: "journal", title: "Journal entries", content: <p>None</p> }],
    });

    const facts = screen.getByText("Project");
    const words = screen.getByText("The rent is due");
    const section = screen.getByRole("heading", { name: "Journal entries" });

    expect(facts.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(words.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("points the way back where the caller said", () => {
    renderDetail({ backTo: "/tasks?status=needs-action" });

    const back = screen.getByRole("link", { name: /Back to the tasks/ });
    expect(back).toHaveAttribute("href", "/tasks?status=needs-action");
  });
});
