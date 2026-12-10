import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { ContactOut } from "@/api/types";
import { DataTable } from "@/components/table/DataTable";
import { buildContactColumns } from "./contact-columns";

/**
 * The contact columns.
 *
 * A contact is a name, a nickname, an organization, a title and how
 * to reach them. The organization groups the contacts.
 */

const CONTACTS: ContactOut[] = [
  {
    uid: "c-1",
    name: "Ada Lovelace",
    given_name: "Ada",
    family_name: "Lovelace",
    additional_names: [],
    name_prefix: null,
    name_suffix: null,
    nickname: "The Enchantress",
    organization: "Analytical Engine Co",
    title: "First programmer",
    emails: ["ada@example.com"],
    phones: ["+44 20 7946 0958"],
    urls: [],
    addresses: [],
    note: "A contact with the fields the contact form offers.",
    birthday: null,
    created: null,
    modified: null,
  },
  {
    uid: "c-2",
    name: "Grace Hopper",
    given_name: "Grace",
    family_name: "Hopper",
    additional_names: [],
    name_prefix: null,
    name_suffix: null,
    nickname: null,
    organization: null,
    title: null,
    emails: ["grace@example.com"],
    phones: [],
    urls: [],
    addresses: [],
    note: null,
    birthday: null,
    created: null,
    modified: null,
  },
];

function renderContacts(view: "table" | "cards" = "table") {
  return render(
    <MemoryRouter>
      <DataTable<ContactOut>
        columns={buildContactColumns({ openHref: (contact) => `/contacts/${contact.uid}` })}
        rows={CONTACTS}
        view={view}
        getRowId={(contact) => contact.uid}
        getRowLabel={(contact) => contact.name}
        cardDescription={(contact) => contact.note ?? ""}
        sort={[]}
        onSortChange={() => undefined}
        page={1}
        pageSize={50}
        total={CONTACTS.length}
        onPageChange={() => undefined}
      />
    </MemoryRouter>,
  );
}

describe("the contact columns", () => {
  it("links the name to the contact", () => {
    renderContacts();

    const table = screen.getByRole("table");
    expect(within(table).getByRole("link", { name: "Ada Lovelace" })).toHaveAttribute(
      "href",
      "/contacts/c-1",
    );
  });

  it("groups the contacts by their organization", () => {
    const columns = buildContactColumns();
    const organization = columns.find((column) => column.id === "organization");

    expect(organization?.group?.value(CONTACTS[0] as ContactOut)).toBe("Analytical Engine Co");
    // The group of the contacts with no organization says so in
    // words.
    expect(organization?.group?.value(CONTACTS[1] as ContactOut)).toBe("");
    expect(organization?.group?.label(CONTACTS[1] as ContactOut)).toBe("No organization");
  });

  it("shows the organization on the card, as a pill", () => {
    renderContacts("cards");

    const card = screen.getByRole("heading", { name: /Ada Lovelace/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    expect(within(card).getByText("Analytical Engine Co")).toBeInTheDocument();
    // A card that says "ORGANIZATION Analytical Engine Co" is a form.
    expect(within(card).queryByText("Organization")).toBeNull();
  });

  it("leaves the organization off the card when the contact has none", () => {
    renderContacts("cards");

    const card = screen.getByRole("heading", { name: /Grace Hopper/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    // A fact that has nothing to say is not a fact.
    expect(within(card).queryByText("Organization")).toBeNull();
  });

  it("leaves the empty fields off the card", () => {
    renderContacts("cards");

    const card = screen.getByRole("heading", { name: /Grace Hopper/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    // Grace Hopper has no nickname, no title and no phone: the card
    // says nothing about them.
    expect(within(card).queryByText("Nickname")).toBeNull();
    expect(within(card).queryByText("Title")).toBeNull();
    expect(within(card).queryByText("Phone")).toBeNull();
    expect(within(card).getByText("grace@example.com")).toBeInTheDocument();
  });
});
