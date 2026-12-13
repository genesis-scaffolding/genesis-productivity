import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { EntityDetail } from "./EntityDetail";

/**
 * The shared detail frame.
 *
 * The contract is small on purpose: a title, the actions, the
 * identity line, the summary, the facts, the sections and the way
 * back. The frame owns the layout and nothing else, so these are the
 * things it must get right.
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
    // An em dash is not a fact, and a panel of em dashes is the noise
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

  it("points the way back where the caller said", () => {
    renderDetail({ backTo: "/tasks?status=needs-action" });

    const back = screen.getByRole("link", { name: /Back to the tasks/ });
    expect(back).toHaveAttribute("href", "/tasks?status=needs-action");
  });

  it("draws the identity line and the summary", () => {
    renderDetail({
      identity: <span>Needs action</span>,
      summary: "The rent is due",
    });

    expect(screen.getByText("Needs action")).toBeInTheDocument();
    expect(screen.getByText("The rent is due")).toBeInTheDocument();
  });
});
