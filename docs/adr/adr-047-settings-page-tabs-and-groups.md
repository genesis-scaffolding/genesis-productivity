# 047. The settings page is a set of category tabs, and a group of settings is a card

## Context

The settings page is one long page. Every setting of the app is
thrown into it: the theme, the account, the ntfy server, the
recurrence count, the game layer, the onboarding state, the eleven
focus backgrounds, and the backup and restore tools.

The page was measured on the dev instance with the committed fixture
(2026-12-15):

- at 1440 by 900 the content column is 4,916 pixels tall, with 24
  cards on it;
- at 390 by 844 the same content is 9,266 pixels tall, eleven
  screens of scrolling.

The shape of the page is the cause. The page renders the flat list of
field descriptors the API sends (ADR-037 section 3a) as one card per
field, and the sections of the document as headings between the
cards. So a reader meets twenty-one cards that all look the same, in
an order that follows the configuration file and not the reader's
head. The two tabs the page has ("Configuration" and "Backup") split
the page from the backup tools and leave everything else in one
pile.

Forces at play:

- **The document stays the source of truth.** ADR-035 and ADR-037
  made the user's configuration a flat list of field descriptors, and
  the settings page a renderer of that list: a new field needs no new
  page code. Any layout must keep that promise, or a new setting
  would need a page change as well as an API change.
- **The sections of the document are already categories.** The
  document carries five sections today: `ntfy`, `recurrence`, `game`,
  `onboarding` and `focus`. They are the categories the reader thinks
  in, and the page throws them away by rendering fields one by one.
- **The vendored tab primitive already has both orientations.** The
  shadcn `Tabs` component in `webui/src/components/ui/tabs.tsx`
  takes an `orientation` prop, and its stylesheet already draws a
  vertical rail and a horizontal strip from it.
- **The repository already does one markup in two places.** The
  navigation rail and the phone's drawer share one `NavList`
  component (ADR-037 section 6). The calendar grid and the bulk sheet
  use `useMediaQuery` to pick a shape. So a page that changes its
  layout with the viewport is not a new idea here.
- **The mobile first rule is a rule about the base layout.** The
  phone layout is the base layout, and every `sm:`, `md:` and `lg:`
  rule only enhances it. A page must not need a second copy of
  itself for the desktop.
- **The tab is URL state.** The conventions
  (`docs/webui-frontend-conventions.md`) put the active tab in the
  query string, so a tab is linkable and the back button works. The
  page already does this for its two tabs.

## Decision

We will organise the settings page into category tabs, and we will
put each group of settings in a card. The phone layout is the base
layout of the same page, not a second page.

### 1. The categories are tabs

The page has six tabs. The tab is URL state (`?tab=`), the first tab
is the default and drops the parameter, and a tab that is not in the
registry falls back to the first one.

| Tab | id | The groups (cards) in it |
|---|---|---|
| General | `general` | Appearance, Account, Game |
| Notifications | `notifications` | ntfy server |
| Focus | `focus` | Default background, Category backgrounds |
| Tasks | `tasks` | Recurring tasks |
| Setup | `setup` | Setup state, Run setup again |
| Data | `data` | Download backup, Restore from backup |

The mapping from the document to the tabs is a registry, and it is
pure data: each tab owns a list of the document's sections. A field
of an owned section lands in the group of that section. A section no
tab owns lands in the General tab, in a group called "Other
settings", so a new section in the API is never a setting the reader
cannot reach.

### 2. A group is a card, and a setting is a row in it

The unit of the page is the group, and a group is a card: a title, an
optional one-line description, and the settings of the group inside
it. A setting inside a group is a row, not a card of its own:

- the label of the field;
- the control (the input, the switch, the background picker);
- the Save and the Clear buttons;
- one muted line with the effective value, the stored value, the
  layer and the path.

The rows are separated by a hairline. The card keeps the group
together, and the row keeps the setting small. The four words the
field shows today (effective value, stored value, layer, path) stay:
they are the vocabulary of the setting, and the row is only a new
place to show them.

The backup tools are groups too. The two cards of the backup panel
become the two groups of the Data tab, and they use the same group
card as the rest of the page.

### 3. One page, one markup, one code path

The page is the vendored `Tabs` with the orientation the viewport
asks for: a horizontal strip of tabs below `lg`, and a vertical rail
of tabs from `lg` up, which is where the app stops being a phone
(ADR-042). The orientation comes from `useMediaQuery(LG_UP)`, the
hook the calendar grid and the bulk sheet already use.

There is no second copy of the page, no viewport JavaScript that
renders a second tree, and no separate mobile component. The same
groups, the same rows and the same URL state serve both widths; the
strip scrolls sideways on a phone, the rail sits on the left on a
desktop.

If the orientation is the one thing the reader cannot agree with,
the fallback is a horizontal strip of tabs at every width, with the
rest of this ADR unchanged.

### 4. What does not change

- The API, the document and the patch convention (ADR-038) are
  untouched. A save still sends one field, a clear still sends an
  explicit `null`.
- The page stays at `/settings`. The router, the nav registry and the
  setup wizard are untouched.
- The Streamlit surface stays frozen (AGENTS.md).
- No new npm dependency. The tab primitive, the card primitive and the
  hook are all in the tree already.

## Status

Proposed. The task is t-6loml2-settings-layout; the plan is
`docs/plans/adr-047-settings-page-tabs-and-groups.md`.

## Consequences

Positive:

- The page stops being one long list. The reader picks a category
  and sees a few hundred pixels of settings, not nine thousand.
- The categories are the ones the document already has, so the
  layout and the data agree.
- A group is one card, so the reader sees the shape of a category
  before the details of a setting.
- The phone is the same page, not a reduced copy of it: every
  setting is reachable at every width.
- The document stays the source of truth. A new field needs no page
  code, and a new section lands in "Other settings" until a tab
  claims it.

Negative:

- The field row is a change to the field card, not only to the page.
  The field's own test pins the words it shows, and the layout moves
  where they sit.
- The tab strip does not fit six tabs on a 360 pixel phone. It
  scrolls sideways in its own area, the way a wide element may scroll
  (`docs/webui-mobile-first.md`).
- The desktop layout depends on the orientation of the tab primitive,
  so a reader who resizes the window across `lg` sees the strip and
  the rail swap. The tab stays selected: it lives in the URL.
- The onboarding state fields are the app's own state, and they are
  noise to a reader. They stay, because the document is the contract,
  and they get a tab of their own.

Neutral:

- The card of the game group is called "Game": the field's own label
  is "Game layer", and a card that repeats its only row says the same
  thing twice.

- The URL parameter names a tab now, not a page: `?tab=focus` is a
  link to the focus settings. The old `?tab=config` and
  `?tab=backup` values fall back to the first tab.
- The backup panel keeps its two cards. They are the groups of the
  Data tab now.
- The background picker was compacted as the plan said: the custom
  URL is asked for only when the user is in custom mode, the choice
  carries a small thumbnail beside it, and the ten category
  backgrounds sit in a grid of tiles from `lg`. The focus tab is
  still the longest one on the page.

## References

- ADR-035: the settings facade, the layers, the validation.
- ADR-037: the SPA, the buckets, the import direction, the mobile
  first rule.
- ADR-038: the patch convention the fields follow.
- ADR-042: `lg` is where the app stops being a phone.
- ADR-045: the focus backgrounds, the eleven fields of the `focus`
  section.
- `docs/webui-frontend-conventions.md`: the tab is URL state; the
  vendored layer carries no application behaviour.
- `docs/webui-mobile-first.md`: the breakpoints, the scroller rule,
  the checklist.
- `docs/webui-shadcn.md`: the vendored `Tabs` and `Card`.
- `docs/webui-dev-workflow.md`: the dev instance, the screenshots,
  the probes.
- `webui/src/routes/settings.tsx`: the page this ADR organises.
- `webui/src/components/ConfigField.tsx`: the field card that becomes
  a row.
