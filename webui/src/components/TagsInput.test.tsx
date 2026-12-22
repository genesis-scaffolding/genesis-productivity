import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TagsInput } from "./TagsInput";

/**
 * The tags input (ADR-048, ADR-050).
 *
 * Without a vocabulary the widget is the widget it always was: type
 * a tag, press Enter (or a comma), and it is committed. With a
 * vocabulary it also offers the matching tags in a dropdown under the
 * field, and a select-only field refuses a tag the vocabulary does
 * not know.
 */

const VOCABULARY = ["state:blocked", "state:doing", "review", "ready"];

function renderInput(props: Partial<React.ComponentProps<typeof TagsInput>> = {}) {
  const onChange = vi.fn();
  const view = render(
    <TagsInput
      tags={[]}
      onChange={onChange}
      placeholder="Add a tag, press Enter…"
      ariaLabel="Add a tag"
      {...props}
    />,
  );
  return { onChange, view };
}

/**
 * The tags input, without a vocabulary.
 *
 * This is the backward-compatibility test: the widget behaves
 * exactly as it does today.
 */
describe("the tags input, without a vocabulary", () => {
  it("commits the draft on Enter", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput();

    await user.type(screen.getByRole("textbox"), "review{Enter}");

    expect(onChange).toHaveBeenCalledWith(["review"]);
  });

  it("commits the draft on a comma", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput();

    await user.type(screen.getByRole("textbox"), "review,");

    expect(onChange).toHaveBeenCalledWith(["review"]);
  });

  it("trims the draft it commits", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput();

    await user.type(screen.getByRole("textbox"), "  review  {Enter}");

    expect(onChange).toHaveBeenCalledWith(["review"]);
  });

  it("does not add a duplicate", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput({ tags: ["review"] });

    await user.type(screen.getByRole("textbox"), "review{Enter}");

    expect(onChange).not.toHaveBeenCalled();
  });

  it("removes the last tag on Backspace, when the draft is empty", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput({ tags: ["one", "two"] });

    await user.type(screen.getByRole("textbox"), "{Backspace}");

    expect(onChange).toHaveBeenCalledWith(["one"]);
  });

  it("commits the draft when the field loses the focus", () => {
    const { onChange } = renderInput();

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "review" } });
    fireEvent.blur(input);

    expect(onChange).toHaveBeenCalledWith(["review"]);
  });

  it("keeps the plain textbox role", () => {
    renderInput();

    expect(screen.getByRole("textbox")).toBe(screen.getByLabelText("Add a tag"));
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});

/**
 * The tags input, with a vocabulary.
 *
 * The dropdown is a plain element under the field: it is not a
 * portal, so the panel that holds the field does not read the
 * reader's pick as a press outside itself.
 */
describe("the tags input, with a vocabulary", () => {
  it("opens the dropdown when the reader types", async () => {
    const user = userEvent.setup();
    renderInput({ suggestions: VOCABULARY });

    await user.type(screen.getByRole("combobox", { name: "Add a tag" }), "re");

    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("lists the suggestions that match the draft", async () => {
    const user = userEvent.setup();
    renderInput({ suggestions: VOCABULARY });

    await user.type(screen.getByRole("combobox", { name: "Add a tag" }), "re");

    expect(screen.getByRole("option", { name: "review" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "ready" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "state:blocked" })).toBeNull();
  });

  it("does not offer the tags that are committed already", async () => {
    const user = userEvent.setup();
    renderInput({ suggestions: VOCABULARY, tags: ["review"] });

    await user.type(screen.getByRole("combobox", { name: "Add a tag" }), "re");

    expect(screen.queryByRole("option", { name: "review" })).toBeNull();
    expect(screen.getByRole("option", { name: "ready" })).toBeInTheDocument();
  });

  it("moves the highlight with the arrow keys and commits it on Enter", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput({ suggestions: VOCABULARY });

    const input = screen.getByRole("combobox", { name: "Add a tag" });
    await user.type(input, "re");
    await user.keyboard("{ArrowDown}");

    const highlighted = screen.getByRole("option", { name: "review" });
    expect(highlighted).toHaveAttribute("aria-selected", "true");
    expect(input).toHaveAttribute("aria-activedescendant", highlighted.id);

    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenCalledWith(["review"]);
  });

  it("drops the highlight when the reader types again", async () => {
    const user = userEvent.setup();
    renderInput({ suggestions: VOCABULARY });

    const input = screen.getByRole("combobox", { name: "Add a tag" });
    await user.type(input, "re");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { name: "review" })).toHaveAttribute("aria-selected", "true");

    await user.type(input, "v");

    expect(screen.getByRole("option", { name: "review" })).toHaveAttribute("aria-selected", "false");
    expect(input).not.toHaveAttribute("aria-activedescendant");
  });

  it("closes the dropdown on Escape and keeps the draft", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput({ suggestions: VOCABULARY });

    const input = screen.getByRole("combobox", { name: "Add a tag" });
    await user.type(input, "re");
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input).toHaveValue("re");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("closes the dropdown when the field loses the focus", async () => {
    const user = userEvent.setup();
    renderInput({ suggestions: VOCABULARY });

    const input = screen.getByRole("combobox", { name: "Add a tag" });
    await user.type(input, "re");
    fireEvent.blur(input);

    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("commits the suggestion that is clicked, and not the draft", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput({ suggestions: VOCABULARY });

    const input = screen.getByRole("combobox", { name: "Add a tag" });
    await user.type(input, "re");
    await user.click(screen.getByRole("option", { name: "review" }));

    // The click commits the suggestion, and only the suggestion: the
    // draft is not committed as well.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(["review"]);
  });

  it("groups the state tags first and the free tags after them", async () => {
    const user = userEvent.setup();
    renderInput({ suggestions: ["state:ready", "ready-now"] });

    await user.type(screen.getByRole("combobox", { name: "Add a tag" }), "e");

    expect(screen.getByText("State")).toBeInTheDocument();
    expect(screen.getByText("Tags")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "state:ready" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "ready-now" })).toBeInTheDocument();
  });

  it("commits a free-form draft that the vocabulary does not know", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput({ suggestions: VOCABULARY });

    await user.type(screen.getByRole("combobox", { name: "Add a tag" }), "zzz{Enter}");

    expect(onChange).toHaveBeenCalledWith(["zzz"]);
  });
});

/**
 * The select-only field.
 *
 * A filter over a tag nobody wrote filters nothing, so the
 * vocabulary is the contract: a tag outside it is refused.
 */
describe("the tags input, select-only", () => {
  it("refuses a draft that matches no suggestion and says so", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput({ suggestions: VOCABULARY, allowFreeform: false });

    const input = screen.getByRole("combobox", { name: "Add a tag" });
    await user.type(input, "zzz{Enter}");

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("No tag matches")).toBeInTheDocument();
    // The draft is kept, so the reader can fix it.
    expect(input).toHaveValue("zzz");
  });

  it("commits the suggestion's own spelling", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput({ suggestions: VOCABULARY, allowFreeform: false });

    await user.type(screen.getByRole("combobox", { name: "Add a tag" }), "REVIEW{Enter}");

    // The tag the API knows is the one that is sent.
    expect(onChange).toHaveBeenCalledWith(["review"]);
  });

  it("commits the suggestion the reader highlights", async () => {
    const user = userEvent.setup();
    const { onChange } = renderInput({ suggestions: VOCABULARY, allowFreeform: false });

    await user.type(screen.getByRole("combobox", { name: "Add a tag" }), "re");
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    expect(onChange).toHaveBeenCalledWith(["ready"]);
  });
});
