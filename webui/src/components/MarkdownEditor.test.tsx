import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { MarkdownEditor } from "./MarkdownEditor";

/**
 * The markdown editor.
 *
 * The draft lives in the editor, so it survives a tab switch and it
 * does not survive a route change.
 */
describe("the markdown editor", () => {
  it("renders the markdown in the preview pane", async () => {
    const user = userEvent.setup();
    render(<MarkdownEditor label="The markdown" />);

    const textarea = screen.getByLabelText("The markdown");
    await user.type(textarea, "# A heading");

    expect(screen.getByRole("heading", { name: "A heading" })).toBeInTheDocument();
  });

  it("keeps the draft when the pane is switched", async () => {
    const user = userEvent.setup();
    render(<MarkdownEditor label="The markdown" />);

    const textarea = screen.getByLabelText("The markdown") as HTMLTextAreaElement;
    await user.type(textarea, "hello");

    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByRole("button", { name: "Preview" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Write" }));
    expect((screen.getByLabelText("The markdown") as HTMLTextAreaElement).value).toBe("hello");
  });

  it("loses the draft when the editor is unmounted", async () => {
    // A route change unmounts the editor, so the draft is gone. The
    // draft is local state, never a provider and never the URL.
    const user = userEvent.setup();
    const first = render(<MarkdownEditor label="The markdown" />);

    const textarea = screen.getByLabelText("The markdown") as HTMLTextAreaElement;
    await user.type(textarea, "hello");
    expect(textarea.value).toBe("hello");

    first.unmount();
    render(<MarkdownEditor label="The markdown" />);

    expect((screen.getByLabelText("The markdown") as HTMLTextAreaElement).value).toBe("");
  });

  it("wraps the selection with the toolbar", async () => {
    const user = userEvent.setup();
    render(<MarkdownEditor label="The markdown" initialValue="hello" />);

    const textarea = screen.getByLabelText("The markdown") as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(0, 5);

    await user.click(screen.getByRole("button", { name: "Bold" }));

    expect((screen.getByLabelText("The markdown") as HTMLTextAreaElement).value).toBe("**hello**");
  });
});
