# 039. The app frame never scrolls, and the content inside it may

## Context

The SPA's shell is a flex row: the navigation, and a column holding
the top bar and the content. ADR-037 put the browser's own scroll
bars in charge of that column, and the shell was sized to
`min-h-screen`.

That works on a desktop, where the layout viewport and the visible
area are the same size. On a phone they are not: the browser's
address bar takes the difference, the frame was sized to the layout
viewport, and the frame was therefore taller than the screen. The
document had that much scroll range, and the header, which is a flex
child of the frame rather than a fixed element, rode out of view with
it. A finger on the header dragged the whole view down.

The same class of bug had a second form, which was not about the
height at all. The task table's columns were shares of the table's
width, so a table that was wider than the space it had squeezed its
columns instead of scrolling. A column one pixel narrower than its
header has the header painted as an ellipsis at the cell's edge, so
the table grew a stray "..." on every header, and it grew more of
them with every column added.

Both problems have the same shape: something that could have scrolled
was sized and squeezed instead, and the user was left with a frame
that moved when it should not have.

The human's rule, in his words:

> The number one rule of UX of our app is that the app frame never
> ever scroll any direction. The content column itself can scroll
> vertically, but never horizontally. However, individual content
> inside that column, while frowned upon, can be allowed to scroll
> horizontally.

That is a rule about **where a scrollbar is allowed to be**, and it
has to be decided rather than discovered: the default behaviour of a
browser is to put the scroll where the content is, which puts it on
the document, and the document is the frame.

There is a second decision inside it. A task table with nine columns
of real content needs about 1,200px. A browser window does not always
have 1,200px. The two ways out are to squeeze the columns or to let
the table scroll. The human chose the scroll:

> I want the table to scroll horizontally within its area. Don't
> scroll the whole app.

## Decision

We will put the scrollbars in three named places, and nowhere else.

### 1. The frame never scrolls, in either direction

The app frame is the visible area and nothing more. It is sized with
`h-dvh`, so it follows the browser's chrome as the chrome appears
and disappears, and it is `overflow-hidden`, so it cannot overflow
itself. The document behind it is locked: `html` and `body` are
`overflow: hidden` with `overscroll-behavior: none`, so the rubber
band at the end of a gesture belongs to nothing.

The consequence is that **the window itself never scrolls**. A reader
who drags anywhere on the frame moves the content column and nothing
else. The header, the navigation and the top bar are always where
they are.

The two pages that are outside the frame - the sign-in page and the
setup wizard - bring their own scroll container, so they still scroll
and the document still does not.

### 2. The content column scrolls vertically and never horizontally

The column below the top bar is the one vertical scroller in the app.
It is `min-h-0 flex-1 overflow-y-auto overscroll-contain`: bounded,
so it cannot push the frame, and contained, so a gesture at its end
stays there instead of chaining to the document.

It never scrolls horizontally. A page that needs more width than the
column has does not get a wider column and does not get a sideways
scrollbar on the page. It gets a narrower layout.

### 3. Content inside the column may scroll horizontally, in its own area

This is the exception, and it is deliberate. A wide table is not
squeezed to fit the column; the table is as wide as its columns need
to be, and **the table's own strip scrolls sideways**. The scrollbar
belongs to the table, not to the page.

The rule that follows from this is the one the human stated: a wide
element gets its own scroller rather than being squeezed. The cost is
that a reader has to scroll to see the last columns of a table, and
the compensation is that the columns which carry the row's identity
and the row's actions are **pinned to the edges of the table** while
it scrolls. The title and the selection strip stay at the left edge
and the row's menu stays at the right edge, so a reader who scrolls
to see a date still sees which task the date belongs to and can still
reach the row's menu. Each pinned cell carries a shadow on the edge
the table continues under, so it is visible that there is more.

### 4. A column is as wide as it needs to be, and the numbers say why

A table's columns have absolute pixel widths, not shares of the
table's width. A share squeezes a column when the table is narrow,
and squeezing is what produced the ellipses on the headers.

Each width is the width its column needs - the width of its header,
the label and the sort chevron and the cell's padding, or the width
of its content, whichever is wider - and **the number it needs is
written next to the number in the code**. A header that is renamed
does not silently need a wider column, because the number next to it
says what it was measured against.

The title is the one flexible column: it takes the width the other
columns leave, because a title is the one thing in a row a reader has
to read. It has a floor, so the table is never narrower than its
columns need; past that, the table scrolls.

### 5. How the rules are kept

The rules are about behaviour that no unit test can see: a frame that
does not move, a header that is not cut off, a table that scrolls in
its own area. They are checked in a browser.

- `tools/scroll-probe.mjs` drives the real app and asserts that the
  frame never scrolls and that the header stays at the top of the
  frame, with and without the band a phone's address bar takes.
- `tools/table-probe.mjs` drives the real app and asserts that no
  header's label is cut off, that the content column does not scroll
  sideways, and that the pinned columns stay in the frame when the
  table scrolls.

Neither probe can be satisfied by a unit test, and both were checked
against a deliberately broken build to confirm that they fail.

## Status

Accepted

## Consequences

Positive:

- The frame never moves. The header and the navigation are always
  where they are, on every device, whatever the content does.
- The address bar on a phone no longer takes the header with it. The
  frame follows the browser's chrome instead of fighting it.
- A table shows its columns at the width they need. The ellipses on
  the headers are gone, and adding a column makes the table wider
  rather than making every column smaller.
- A reader who scrolls a table sideways keeps the task and the row's
  actions in view.
- The rule is written down, so the next person who makes a wide
  element knows whether it may scroll or has to fit.

Negative:

- The task table needs about 1,200px and a browser window does not
  always have it. Between 1,344px and 1,535px the table scrolls
  sideways by up to 180px. It fits from 1,536px up.
- Below the table breakpoint the rows are cards, so a reader on a
  1,280px window gets a stack of cards rather than a table.
- A pinned cell has to be opaque and has to follow the row's hover
  and selection colour, which is more work than a cell that is
  painted once.
- The content column's width is capped, so a table cannot use a
  wide screen by making itself wider; it has to scroll.

Neutral:

- The sign-in page and the setup wizard are outside the frame and
  carry their own scroll container. They are the only pages in the app
  whose content scrolls in something other than the content column.
- A table's horizontal scroller is inside the table's own area. It is
  not a page-level scrollbar, and the page-level rule is unchanged.
- ADR-037's mobile-first section is unchanged: the base layout is
  still the phone layout, and a breakpoint still never removes a
  capability. This ADR decides where a scrollbar may be, not what a
  page contains.

## References

- ADR-037: the Vite and React SPA. The shell, the top bar and the
  content column are decided there. This ADR decides where their
  scrollbars are.
- `docs/webui-mobile-first.md`: the shell's rules and the checklist a
  page is reviewed against.
- `webui/src/App.tsx`: the frame and the content column.
- `webui/src/components/table/DataTable.tsx`: the table's own
  horizontal scroller and the pinned columns.
- `tools/scroll-probe.mjs` and `tools/table-probe.mjs`: the browser
  checks that keep the rules.
