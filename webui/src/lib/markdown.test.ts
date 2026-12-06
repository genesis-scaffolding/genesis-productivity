import { describe, expect, it } from "vitest";

import { applyMarkdownAction, markdownExcerpt } from "./markdown";

/**
 * The markdown toolbar.
 *
 * Every action is a pure function on a text and a selection, so the
 * actions are tested without a DOM.
 */

describe("the markdown toolbar", () => {
  it("wraps the selection in bold", () => {
    const edit = applyMarkdownAction("hello world", { start: 0, end: 5 }, "bold");

    expect(edit.value).toBe("**hello** world");
    expect(edit.range).toEqual({ start: 2, end: 7 });
  });

  it("wraps the selection in italic", () => {
    const edit = applyMarkdownAction("hello", { start: 0, end: 5 }, "italic");

    expect(edit.value).toBe("*hello*");
  });

  it("puts the code markers around the selection", () => {
    const edit = applyMarkdownAction("x = 1", { start: 0, end: 5 }, "code");

    expect(edit.value).toBe("`x = 1`");
  });

  it("puts the heading marker in front of every line", () => {
    const edit = applyMarkdownAction("one\ntwo", { start: 0, end: 7 }, "heading");

    expect(edit.value).toBe("## one\n## two");
  });

  it("puts the bullet marker in front of every line", () => {
    const edit = applyMarkdownAction("one\ntwo", { start: 0, end: 7 }, "bullet-list");

    expect(edit.value).toBe("- one\n- two");
  });

  it("puts the task marker in front of every line", () => {
    const edit = applyMarkdownAction("one", { start: 0, end: 3 }, "task-list");

    expect(edit.value).toBe("- [ ] one");
  });

  it("puts the quote marker in front of every line", () => {
    const edit = applyMarkdownAction("one\ntwo", { start: 0, end: 7 }, "quote");

    expect(edit.value).toBe("> one\n> two");
  });

  it("makes a link out of the selection and puts the caret on the url", () => {
    const edit = applyMarkdownAction("see the docs", { start: 8, end: 12 }, "link");

    expect(edit.value).toBe("see the [docs](url)");
    expect(edit.range).toEqual({ start: 15, end: 15 });
  });

  it("makes an empty link when nothing is selected", () => {
    const edit = applyMarkdownAction("", { start: 0, end: 0 }, "link");

    expect(edit.value).toBe("[](url)");
    expect(edit.range).toEqual({ start: 1, end: 1 });
  });

  it("inserts the marker at the caret when nothing is selected", () => {
    const edit = applyMarkdownAction("text", { start: 4, end: 4 }, "bold");

    expect(edit.value).toBe("text****");
  });
});

describe("the markdown excerpt", () => {
  it("strips the markers and collapses the whitespace", () => {
    const excerpt = markdownExcerpt("# Title\n\nSome **bold** text.");

    expect(excerpt).toBe("Title Some bold text.");
  });

  it("cuts the excerpt at the given length", () => {
    const excerpt = markdownExcerpt("abcdefghij", 5);

    expect(excerpt).toBe("abcd…");
  });
});
