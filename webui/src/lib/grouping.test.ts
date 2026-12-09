import { describe, expect, it } from "vitest";

import { groupRows } from "./grouping";

interface Row {
  uid: string;
  status: string;
}

const ROWS: Row[] = [
  { uid: "1", status: "in-progress" },
  { uid: "2", status: "needs-action" },
  { uid: "3", status: "in-progress" },
  { uid: "4", status: "completed" },
];

describe("the groups of a list", () => {
  it("puts the rows that share a value in one group", () => {
    const groups = groupRows(ROWS, {
      value: (row) => row.status,
      label: (row) => row.status,
    });

    expect(groups.map((group) => group.key)).toEqual(["in-progress", "needs-action", "completed"]);
    expect(groups[0]?.rows.map((row) => row.uid)).toEqual(["1", "3"]);
  });

  it("keeps the order of the rows inside a group", () => {
    const groups = groupRows(ROWS, {
      value: (row) => row.status,
      label: (row) => row.status,
    });

    expect(groups[0]?.rows.map((row) => row.uid)).toEqual(["1", "3"]);
  });

  it("names the group after the first row of it", () => {
    const groups = groupRows(ROWS, {
      value: (row) => row.status,
      label: (row) => row.status.toUpperCase(),
    });

    expect(groups.map((group) => group.label)).toEqual(["IN-PROGRESS", "NEEDS-ACTION", "COMPLETED"]);
  });

  it("comes in the order the grouping says, when it says one", () => {
    const groups = groupRows(ROWS, {
      value: (row) => row.status,
      label: (row) => row.status,
      order: ["needs-action", "in-progress", "completed"],
    });

    expect(groups.map((group) => group.key)).toEqual(["needs-action", "in-progress", "completed"]);
  });

  it("puts a value the order does not name after the ones it names", () => {
    const groups = groupRows(ROWS, {
      value: (row) => row.status,
      label: (row) => row.status,
      order: ["needs-action"],
    });

    expect(groups.map((group) => group.key)).toEqual(["needs-action", "in-progress", "completed"]);
  });

  it("keeps the unlisted values in the order they appear", () => {
    const groups = groupRows(ROWS, {
      value: (row) => row.status,
      label: (row) => row.status,
      order: ["completed"],
    });

    // "completed" is named by the order, so it comes first. The other
    // two keep the order they appeared in.
    expect(groups.map((group) => group.key)).toEqual(["completed", "in-progress", "needs-action"]);
  });

  it("has no groups for no rows", () => {
    const groups = groupRows<Row>([], {
      value: (row) => row.status,
      label: (row) => row.status,
    });

    expect(groups).toEqual([]);
  });
});
