# Mobile first

The SPA is built for the phone first. The base layout is the phone layout.
Every `sm:`, `md:`, `lg:` and `xl:` rule only enhances it, and no rule
removes a capability the base layout has.

The decision is recorded in
`docs/adr/adr-037-vite-react-spa-and-client-server-boundary.md`
(section 6).

> Copied from `genesis-template-python/docs/webui-mobile-first.md` during
> the Vite + React SPA port (ADR-037). The template's
> `docs/arch/adr-010-mobile-first-webui.md` is the same decision and is
> retargeted at ADR-037 here.

## The breakpoints

Tailwind's defaults are the vocabulary.

| Name | From | The screen |
|---|---|---|
| base | 0 | 360, 390, 430 wide phones |
| `sm:` | 640 | large phone landscape, small tablet |
| `md:` | 768 | iPad portrait, 768 and 834 wide |
| `lg:` | 1024 | iPad landscape, small laptop |
| `table:` | 1200 | a wide data table: the task table's nine columns |
| `xl:` | 1280 | 13 inch laptop |
| `2xl:` | 1536 | 14 inch laptop at native width, 1920 wide |

Widths of 2560 and above are out of scope for now.

`table:` is not one of Tailwind's defaults. It is a breakpoint of this
project, declared in the theme (`--breakpoint-table: 75rem` in
`webui/src/styles/index.css`), so the rule that decides when a wide
table becomes a list of cards is named in one place.

## The shell

- The navigation is a drawer below `lg` and a persistent rail at `lg` and
  above. Both are the same markup, so there is no viewport JavaScript, no
  flash and no second copy of the nav.
- The content column is centred and capped: `px-4 sm:px-6 lg:px-8` and
  `max-w-5xl lg:max-w-6xl 2xl:max-w-7xl`. The content never grows past
  1280px, so a 1920 screen shows the same page with margins.
- The top bar is one row at every width. Below `sm` the theme switcher
  collapses into a dropdown menu.
- A narrow data table (the contacts, the recurrence series) is a table
  at `md` and above. Below `md` every row is a card that carries the
  column headers as labels.
- A wide data table (the task table) is a table at `table` and above.
  Below that the task table is a list of cards. Its columns have
  absolute widths, each one the width its header or its content
  needs, and the number it needs is written next to the number in
  `webui/src/components/tasks/task-columns.tsx`. The table is as wide
  as its columns need and **the table's own strip scrolls sideways**
  when the column has not the room; the page never does. The title
  and the selection strip are pinned to the left edge of the table and
  the row's menu to the right edge, so a reader who scrolls sideways
  keeps the task and the actions in view. ADR-039 decides this.
- The add task form opens in a side panel from `lg` up, over the page
  the button was pressed on: the page keeps its filters, its sort and
  its scroll position behind the panel. Below `lg` the button
  navigates to `/tasks/new`, which stays the deep link, the shareable
  page, and the phone's surface. ADR-042 decides this.
- The phone's capture button opens the quick add tray: a column of
  pills above the button, the button turning into an `x` while the
  tray is open. The tray is a fixed overlay, so it adds no scrollbar
  to the frame, and its pills are at least 44 by 44 CSS pixels. The
  tray has two modes: while no session is running it holds the start
  pills, and while a session is running it holds one red-ish pill that
  stops it. ADR-052 decides this.

`PageContainer` owns the gutters and the capped width. A page never
re-implements them.

## The rules

**The frame never scrolls.** The app frame is the visible area and it
does not move: not sideways, not up and down. It is sized with
`h-dvh` and it is `overflow-hidden`, and the document behind it is
locked. A drag anywhere on the frame moves the content column and
nothing else, so the header and the navigation are always where they
are. The content column scrolls vertically and never horizontally.
ADR-039 decides this and says where the scrollbar may be.

**A wide element gets its own scroller.** A wide element does not
squeeze itself to fit the content column and does not widen the
column. It keeps the width it needs and scrolls sideways **in its own
area**. The task table is the one that does this today. The cost is
that a reader scrolls to see the last columns, and the compensation
is that the columns which carry the row's identity and the row's
actions are pinned to the table's edges while it scrolls.

**Text truncates.** A long API path, a long project name and a long error
message truncate inside a bounded box. `truncate` on the element, `min-w-0`
on the flex or grid parent.

**Tap targets are at least 44 by 44 CSS pixels.** The base layer enforces it
for every button and button-like role on a touch device
(`@media (pointer: coarse)`). A primary control is `h-11` in the base layout
and relaxes to `h-9` from `sm` up. The `coarse:` variant is available for
the cases the base rule does not cover, for example a nav link.

The one exception is a checkbox in a table cell. The base rule resizes the
checkbox itself, and a table's selection column is 40px wide, so the cell
clipped the overflow and the box was drawn as a tall rectangle with its
right edge cut off. A table row is not a phone control: the **cell** is the
touch surface there, it is 40px wide and the row is 65px tall, and a tap
anywhere in the cell toggles the row.

**A breakpoint never removes a capability.** If the phone layout can sort,
filter or open something, the wider layout can too.

## The checklist

Run it before a page is merged.

1. Open the page at 360px wide. There is no horizontal scrollbar on
   the page.
2. The frame does not move: drag the header and the whole view stays
   where it is. Only the content moves.
3. The navigation is reachable with one tap from every page.
4. Every interactive target is at least 44 by 44 CSS pixels.
5. A long value truncates instead of pushing the layout wider.
6. The top bar is one row.
7. A table becomes cards, and the cards still carry every column. A
   wide table becomes cards at `table`, a narrow one at `md`.
8. A wide table scrolls sideways **inside its own area**, not on the
   page.
9. The page is capped. A 1920 screen shows the same page with margins.

## How to check it by hand

```
make webui-install   # once: npm ci
make dev             # FastAPI with reload plus the vite dev server
```

Open the SPA at 360, 390, 430, 768, 834, 1024, 1280, 1440, 1512 and 1920 CSS
pixels wide. The browser devtools device toolbar sets the width.

Check light and dark at every width. The token map touches both blocks.

The gate has no browser. The type check, the build, eslint and vitest catch
type, lint and unit errors. The widths are checked by hand, with this
checklist.

## What a new page does

- Put the page in `webui/src/routes/`, register it in the router and the nav.
- Wrap the content in `PageContainer`, or let the shell do it.
- Start from the base layout. Add `sm:`, `md:` or `lg:` rules to enhance it.
- Use `grid-cols-1 sm:grid-cols-2` for a stat row, never the other way
  round.
- Truncate long text inside a `min-w-0` box.
