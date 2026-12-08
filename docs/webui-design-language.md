# The design language

How the SPA looks, and why. It is written **as the pieces land**, not
before them: a language written by someone who has not seen the
result is a wish list, and this one has to survive contact with a
human looking at a phone.

Every rule here is a decision that was made and then seen. If a rule
is wrong, change it here and in the code in the same commit, and say
why.

## The type scale

Six steps, named by the job the text does. The name says what the text
IS, not how big it happens to be, so a size can change later without
the role moving.

| Class | Size | The job |
|---|---|---|
| `text-display` | 28px | the page title. The largest thing on the page, by a wide margin. |
| `text-figure` | 24px | the number that is the point of a card. |
| `text-title` | 20px | the subject of a detail page (the task, the contact, the entry). |
| `text-lead` | 16px | a card's title, a section's heading. |
| `text-body` | 14px | body copy, a table cell, a form value. |
| `text-label` | 12px | an uppercase field label, a button, a meta line. |
| `text-micro` | 11px | a badge, a timestamp, a chart label. |

The rules:

- **One page title, at `text-display`.** Every page has exactly one,
  and it is the page's own title, not the app's name. The app's name
  lives in the top bar and is not a title.
- **A card's title is `text-lead`, never `text-display` or `text-title`.**
  A card is one of many on the page; a card that shouts makes the
  page unreadable.
- **A section heading is `text-lead` and sentence case.** The old
  uppercase-micro heading (`ACTIVE ASSIGNMENTS (11)`) is the badge of
  a dashboard and it is gone.
- **Uppercase is for field labels only.** A label names a field
  (`STATUS`, `ASSIGNED`). A heading names a section, and a section
  has a reader, not a form.
- **A label is `text-label` and a value is `text-body`.** The pair
  must be two steps apart or the reader cannot tell them apart.

Tailwind's own `text-sm`, `text-xs` and the rest still exist and mean
the same sizes; the vendored primitives use them. They are the legacy
vocabulary. **New code uses the named scale.**

### The font

One family: Geist Variable, bundled with the app (`@fontsource-variable/geist`).
No third-party font request, so the app works offline and behind a
firewall.

`--font-display` is the slot for a second, display face. It points at
the body family for now. The art direction pass will fill it, and
because it is a token, that pass touches no component.

## The colour

Ten semantic tokens, defined in `webui/src/styles/index.css`:

| Token | What it is |
|---|---|
| `--canvas` | the page behind everything |
| `--panel` | a card, a bar, a raised surface |
| `--panel-muted` | a recessed surface, a chip |
| `--line` | a border |
| `--ink` | the text |
| `--ink-muted` | secondary text |
| `--brand` | the one accent: the primary action, the active state |
| `--brand-ink` | the text on the accent |
| `--danger` | something is wrong |
| `--success` | something is done |

The rule: **a component names a token, never a colour.** `text-ink`,
`bg-panel`, `border-line`. A raw palette colour (`slate-500`,
`blue-600`) is a finding, not a style: there are nine in the app and
all nine are chart fills.

The dark theme is the same ten tokens with different values. It is not
a second theme; it is the same theme in a different room.

## The spacing and the radius

Tailwind's scale, used as it is. The radius is one value (`--radius`,
0.625rem) with four steps derived from it. A page invents no sizes.

## What is not decided yet

- The mobile shell (the bottom bar and the capture button).
- The card anatomy: one card shared by every list, or a card per
  page.
- The detail page's identity line.
- The calendar's shape.
