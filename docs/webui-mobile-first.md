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
  Its nine columns need about 1,040px of table width to be readable,
  so below 1200px the task table is a list of cards. The columns
  themselves are fixed: the table is a fixed-layout table, every cell
  clips its content, and a column is never wider than the header it
  carries.

`PageContainer` owns the gutters and the capped width. A page never
re-implements them.

## The rules

**No horizontal scroll.** The page never scrolls sideways. A wide element
gets `min-w-0`, a long text gets `truncate`, and a grid gets a column count
that fits the base layout.

**Text truncates.** A long API path, a long project name and a long error
message truncate inside a bounded box. `truncate` on the element, `min-w-0`
on the flex or grid parent.

**Tap targets are at least 44 by 44 CSS pixels.** The base layer enforces it
for every button and button-like role on a touch device
(`@media (pointer: coarse)`). A primary control is `h-11` in the base layout
and relaxes to `h-9` from `sm` up. The `coarse:` variant is available for
the cases the base rule does not cover, for example a nav link.

**A breakpoint never removes a capability.** If the phone layout can sort,
filter or open something, the wider layout can too.

## The checklist

Run it before a page is merged.

1. Open the page at 360px wide. There is no horizontal scrollbar.
2. The navigation is reachable with one tap from every page.
3. Every interactive target is at least 44 by 44 CSS pixels.
4. A long value truncates instead of pushing the layout wider.
5. The top bar is one row.
6. A table becomes cards, and the cards still carry every column. A
   wide table becomes cards at `table`, a narrow one at `md`.
7. The page is capped. A 1920 screen shows the same page with margins.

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
