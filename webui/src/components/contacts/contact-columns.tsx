import { Link } from "react-router-dom";

import type { ContactOut } from "@/api/types";
import type { Column } from "@/components/table/DataTable";

/**
 * The widths of the contact columns, in pixels.
 *
 * They are the widths their content needs, the way the task, the
 * project, the journal and the series columns' widths are. The name is
 * the flexible column: it takes the width the other columns leave,
 * and it has a floor, so the table scrolls sideways inside its own
 * frame rather than the page scrolling.
 */
const NAME_MIN_WIDTH = 180;
const NICKNAME_WIDTH = 130;
const ORGANIZATION_WIDTH = 180;
const TITLE_WIDTH = 150;
const EMAIL_WIDTH = 210;
const PHONE_WIDTH = 150;

export interface ContactColumnOptions {
  /**
   * Where the contact's own page is.
   *
   * Absent means the name is not a link.
   */
  openHref?: (contact: ContactOut) => string;
}

/**
 * The contact column set.
 *
 * The contacts table owns the meaning of a contact: which columns
 * there are, how a cell reads and what the rows are grouped by. The
 * generic table owns the mechanics of the table itself.
 */
export function buildContactColumns(options: ContactColumnOptions = {}): Array<Column<ContactOut>> {
  const { openHref } = options;

  return [
    {
      id: "name",
      header: "Name",
      sortKey: "name",
      flexible: true,
      minWidth: NAME_MIN_WIDTH,
      // The name stays at the left edge: a reader who scrolls to see
      // an email still sees whose email it is.
      sticky: "left",
      // The card's heading: the name names the contact, so it is the
      // heading of the card and the link to the contact.
      cardHeading: true,
      cardHref: openHref ? (contact) => openHref(contact) : undefined,
      render: (contact) => {
        if (!openHref) return <span className="min-w-0 truncate font-medium text-ink">{contact.name}</span>;
        return (
          <Link
            to={openHref(contact)}
            className="min-w-0 truncate font-medium text-ink no-underline hover:text-brand"
          >
            {contact.name}
          </Link>
        );
      },
      // The card has the whole width for the name, so it wraps there
      // instead of being cut off.
      cardRender: (contact) => (
        <span className="min-w-0 break-words font-medium whitespace-normal text-ink">
          {contact.name}
        </span>
      ),
    },
    {
      id: "nickname",
      header: "Nickname",
      sortKey: "nickname",
      width: NICKNAME_WIDTH,
      render: (contact) => contact.nickname ?? "—",
      // A fact that has nothing to say is not a fact: a card that
      // says "NICKNAME —" is a card with a hole in it.
      cardRender: (contact) => (contact.nickname ? <span>{contact.nickname}</span> : null),
    },
    {
      id: "organization",
      header: "Organization",
      sortKey: "organization",
      width: ORGANIZATION_WIDTH,
      // The organization groups the rows: the people who work
      // somewhere. The organizations have no order of their own, so
      // their groups come in the order they first appear.
      group: {
        value: (contact) => contact.organization ?? "",
        // The group of the contacts with no organization says so in
        // words: it is a group of people, not a gap.
        label: (contact) => contact.organization ?? "No organization",
      },
      // The organization is always shown on the card: where a person
      // works is one of the facts a person scans a list for.
      cardAlways: true,
      render: (contact) => contact.organization ?? "—",
      // The card says nothing about an organization the contact does
      // not have: the pill would say "(none)", which is a fact about
      // the absence of a fact.
      cardRender: (contact) => {
        if (!contact.organization) return null;
        return <span>{contact.organization}</span>;
      },
    },
    {
      id: "title",
      header: "Title",
      sortKey: "title",
      width: TITLE_WIDTH,
      render: (contact) => contact.title ?? "—",
      cardRender: (contact) => (contact.title ? <span>{contact.title}</span> : null),
    },
    {
      id: "email",
      header: "Email",
      width: EMAIL_WIDTH,
      render: (contact) => contact.emails[0] ?? "—",
      cardRender: (contact) => (contact.emails[0] ? <span>{contact.emails[0]}</span> : null),
    },
    {
      id: "phone",
      header: "Phone",
      width: PHONE_WIDTH,
      render: (contact) => contact.phones[0] ?? "—",
      cardRender: (contact) => (contact.phones[0] ? <span>{contact.phones[0]}</span> : null),
    },
  ];
}
