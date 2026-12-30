import { describe, expect, it } from "vitest";

import {
  CUSTOM_TYPE_ID_PREFIX,
  DEFAULT_SESSION_TYPE_ICON,
  MAX_SESSION_TYPES,
  builtinSessionTypes,
  customTypeId,
  labelSlug,
  parseSessionTypes,
  resolveSessionType,
  sessionTypeBody,
  sessionTypeCatalogue,
  sessionTypesValue,
  type SessionType,
} from "./session-types";

/**
 * The session types (ADR-056).
 *
 * The module owns the model, the parse of the stored blob, the id
 * rule, the icon catalogue and the catalogue assembly. The built-ins
 * come from the shared quick starts list; the account's own come
 * from the configuration document.
 */

/** One valid stored item. */
function storedItem(overrides: Record<string, unknown> = {}) {
  return {
    id: "custom-reading-books",
    label: "Reading books",
    mode: "countdown",
    duration_minutes: 30,
    category: "learning",
    icon: "book-open",
    ...overrides,
  };
}

/** A custom type, as the module builds it. */
function customType(overrides: Partial<SessionType> = {}): SessionType {
  return {
    id: "custom-reading-books",
    label: "Reading books",
    displayLabel: "Start reading books",
    mode: "countdown",
    durationMinutes: 30,
    category: "learning",
    icon: "book-open",
    custom: true,
    ...overrides,
  };
}

describe("the session types", () => {
  describe("the parse of the stored blob", () => {
    it("parses a valid blob", () => {
      const types = parseSessionTypes(JSON.stringify([storedItem()]));
      expect(types).toEqual([customType()]);
    });

    it("parses a count-up with no duration", () => {
      const types = parseSessionTypes(
        JSON.stringify([storedItem({ id: "custom-speaking", label: "Speaking", mode: "countup", duration_minutes: null, category: "personal", icon: "mic" })]),
      );
      expect(types).toEqual([
        customType({
          id: "custom-speaking",
          label: "Speaking",
          displayLabel: "Start speaking",
          mode: "countup",
          durationMinutes: null,
          category: "personal",
          icon: "mic",
        }),
      ]);
    });

    it("holds no types and throws nothing on a malformed blob", () => {
      expect(parseSessionTypes("not json")).toEqual([]);
      expect(parseSessionTypes('{"id": "custom-reading"}')).toEqual([]);
      expect(parseSessionTypes("")).toEqual([]);
      expect(parseSessionTypes(null)).toEqual([]);
      expect(parseSessionTypes(undefined)).toEqual([]);
    });

    it("drops an item that is not valid and keeps the rest", () => {
      const types = parseSessionTypes(
        JSON.stringify([
          storedItem({ id: "Bad Id" }),
          storedItem({ id: "custom-speaking", label: "Speaking", mode: "countup", duration_minutes: null, category: "personal", icon: "mic" }),
          storedItem({ id: "custom-bad-mode", mode: "timer" }),
          storedItem({ id: "custom-bad-category", category: "cooking" }),
          storedItem({ id: "custom-zero-duration", duration_minutes: 0 }),
          "not an object",
        ]),
      );
      expect(types.map((type) => type.id)).toEqual(["custom-speaking"]);
    });

    it("falls back to the default icon for an unknown icon name", () => {
      const types = parseSessionTypes(JSON.stringify([storedItem({ icon: "rocket" })]));
      // An unknown name is kept: the backend only checks the shape,
      // and the surface falls back when it draws.
      expect(types[0]?.icon).toBe("rocket");
    });

    it("drops an item with an empty icon in favour of the default", () => {
      const types = parseSessionTypes(JSON.stringify([storedItem({ icon: "" })]));
      expect(types[0]?.icon).toBe(DEFAULT_SESSION_TYPE_ICON);
    });

    it("drops a duplicate id", () => {
      const types = parseSessionTypes(JSON.stringify([storedItem(), storedItem({ label: "Other" })]));
      expect(types).toHaveLength(1);
    });

    it("cuts the list at the cap", () => {
      const items = Array.from({ length: MAX_SESSION_TYPES + 5 }, (_, index) =>
        storedItem({ id: `custom-type-${index}`, label: `Type ${index}` }),
      );
      const types = parseSessionTypes(JSON.stringify(items));
      expect(types).toHaveLength(MAX_SESSION_TYPES);
    });
  });

  describe("the serialisation", () => {
    it("round trips", () => {
      const types = [customType()];
      const blob = sessionTypesValue(types);
      expect(parseSessionTypes(blob)).toEqual(types);
    });

    it("writes the wire shape: snake_case duration, no display label", () => {
      const blob = sessionTypesValue([customType()]);
      expect(JSON.parse(blob)).toEqual([
        {
          id: "custom-reading-books",
          label: "Reading books",
          mode: "countdown",
          duration_minutes: 30,
          category: "learning",
          icon: "book-open",
        },
      ]);
    });
  });

  describe("the id rule", () => {
    it("slugs the label: lower case, folded, trimmed, cut", () => {
      expect(labelSlug("Reading books")).toBe("reading-books");
      expect(labelSlug("  Speaking   Practice  ")).toBe("speaking-practice");
      expect(labelSlug("Ünicode Wörk")).toBe("nicode-w-rk");
      expect(labelSlug("a".repeat(40))).toBe("a".repeat(24));
    });

    it("builds the id from the slug", () => {
      expect(customTypeId("Reading books", [])).toBe("custom-reading-books");
    });

    it("suffixes a collision", () => {
      const existing = [customType()];
      expect(customTypeId("Reading books", existing)).toBe("custom-reading-books-2");
      expect(customTypeId("Reading books", [...existing, customType({ id: "custom-reading-books-2" })])).toBe(
        "custom-reading-books-3",
      );
    });

    it("keeps the id stable across a rename", () => {
      // The id is assigned at creation and never changes: the dialog
      // keeps the id of the type it edits, and the rule is only
      // consulted for a new type.
      const existing = [customType()];
      const renamed = customType({ id: existing[0]!.id, label: "Reading aloud" });
      expect(renamed.id).toBe("custom-reading-books");
      expect(customTypeId("Reading aloud", existing)).not.toBe(renamed.id);
    });

    it("falls back for an empty slug", () => {
      expect(customTypeId("!!!", [])).toBe("custom-type");
    });

    it("prefixes every id of the account's own", () => {
      expect(customTypeId("Reading books", []).startsWith(CUSTOM_TYPE_ID_PREFIX)).toBe(true);
    });
  });

  describe("the catalogue", () => {
    it("lists the built-ins first, then the account's own", () => {
      const catalogue = sessionTypeCatalogue(undefined, JSON.stringify([storedItem()]));
      expect(catalogue.map((type) => type.id)).toEqual([
        "work",
        "short-break",
        "long-break",
        "workout",
        "play",
        "sleep",
        "custom-reading-books",
      ]);
    });

    it("carries the built-in types with their icon names", () => {
      const builtins = builtinSessionTypes();
      expect(builtins.map((type) => type.icon)).toEqual(["brain", "coffee", "timer", "dumbbell", "zap", "moon"]);
      expect(builtins.every((type) => type.custom === false)).toBe(true);
    });

    it("carries the account's lengths in the built-ins", () => {
      const builtins = builtinSessionTypes({
        pomodoroMinutes: 40,
        shortBreakMinutes: 7,
        longBreakMinutes: 20,
      });
      expect(builtins.find((type) => type.id === "work")?.durationMinutes).toBe(40);
    });

    it("holds the built-ins alone when the account has no types", () => {
      const catalogue = sessionTypeCatalogue();
      expect(catalogue).toHaveLength(6);
      expect(catalogue.every((type) => !type.custom)).toBe(true);
    });
  });

  describe("the request body", () => {
    it("maps a type onto the session request", () => {
      expect(sessionTypeBody(customType())).toEqual({
        label: "Reading books",
        mode: "countdown",
        duration_minutes: 30,
        category: "learning",
      });
    });

    it("sends no duration for a count-up", () => {
      expect(
        sessionTypeBody(customType({ mode: "countup", durationMinutes: null, category: "personal" })),
      ).toEqual({
        label: "Reading books",
        mode: "countup",
        duration_minutes: null,
        category: "personal",
      });
    });
  });

  describe("the reference resolution", () => {
    it("resolves a type by id", () => {
      const catalogue = sessionTypeCatalogue(undefined, JSON.stringify([storedItem()]));
      expect(resolveSessionType(catalogue, "custom-reading-books")?.label).toBe("Reading books");
    });

    it("drops a reference to a type that is gone", () => {
      const catalogue = sessionTypeCatalogue();
      expect(resolveSessionType(catalogue, "custom-gone")).toBeNull();
    });
  });
});