import { describe, expect, it } from "vitest";

import type { ContactOut } from "@/api/types";

import {
  buildContactCreate,
  buildContactPatch,
  contactDraft,
  emptyContactDraft,
  splitLines,
} from "./ContactFormDialog";

/**
 * The body of the contact form.
 *
 * The edit follows the patch convention (ADR-038): a field the user
 * did not touch is absent from the body, and a field the user emptied
 * is an explicit `null`, so it is cleared.
 */

const CONTACT: ContactOut = {
  uid: "c-1",
  name: "Ada Lovelace",
  given_name: "Ada",
  family_name: "Lovelace",
  additional_names: ["M"],
  name_prefix: "Dr.",
  name_suffix: null,
  nickname: "The Enchantress",
  organization: "Analytical Engine Co",
  title: "Programmer",
  emails: ["ada@example.com"],
  phones: [],
  urls: [],
  addresses: [],
  note: "First programmer",
  birthday: "1815-12-10",
  created: null,
  modified: null,
};

describe("the contact patch", () => {
  it("leaves an untouched field out of the body", () => {
    const draft = contactDraft(CONTACT);

    expect(buildContactPatch(CONTACT, draft)).toEqual({});
  });

  it("sends a changed field as its value", () => {
    const draft = { ...contactDraft(CONTACT), organization: "Analytical Engine Ltd" };

    expect(buildContactPatch(CONTACT, draft)).toEqual({
      organization: "Analytical Engine Ltd",
    });
  });

  it("sends an emptied field as an explicit null", () => {
    const draft = { ...contactDraft(CONTACT), organization: "" };

    expect(buildContactPatch(CONTACT, draft)).toEqual({ organization: null });
  });

  it("sends an emptied list field as an explicit null", () => {
    const draft = { ...contactDraft(CONTACT), emails: "" };

    expect(buildContactPatch(CONTACT, draft)).toEqual({ emails: null });
  });

  it("sends a changed list field as its values", () => {
    const draft = { ...contactDraft(CONTACT), emails: "ada@example.com\nada@math.org" };

    expect(buildContactPatch(CONTACT, draft)).toEqual({
      emails: ["ada@example.com", "ada@math.org"],
    });
  });

  it("clears a birthday that the user emptied", () => {
    const draft = { ...contactDraft(CONTACT), birthday: "" };

    expect(buildContactPatch(CONTACT, draft)).toEqual({ birthday: null });
  });

  it("leaves a field that was empty and stayed empty out of the body", () => {
    // The contact has no name suffix, and the draft has none either.
    const draft = { ...contactDraft(CONTACT), name_suffix: "" };

    expect(buildContactPatch(CONTACT, draft)).toEqual({});
  });
});

describe("the contact creation", () => {
  it("sends the name and the values of the form", () => {
    const draft = {
      ...emptyContactDraft(),
      name: "Grace Hopper",
      emails: "grace@example.com",
      organization: "Navy",
    };

    expect(buildContactCreate(draft)).toMatchObject({
      name: "Grace Hopper",
      emails: ["grace@example.com"],
      organization: "Navy",
    });
  });

  it("leaves an empty optional field out", () => {
    const draft = { ...emptyContactDraft(), name: "Grace Hopper" };

    expect(buildContactCreate(draft).organization).toBeUndefined();
  });
});

describe("the draft", () => {
  it("seeds the draft from the contact", () => {
    const draft = contactDraft(CONTACT);

    expect(draft.name).toBe("Ada Lovelace");
    expect(draft.given_name).toBe("Ada");
    expect(draft.emails).toBe("ada@example.com");
    expect(draft.additional_names).toBe("M");
    expect(draft.title).toBe("Programmer");
    expect(draft.birthday).toBe("1815-12-10");
  });

  it("splits a textarea into its values", () => {
    expect(splitLines("a\n\n b \n")).toEqual(["a", "b"]);
    expect(splitLines("")).toEqual([]);
  });
});
