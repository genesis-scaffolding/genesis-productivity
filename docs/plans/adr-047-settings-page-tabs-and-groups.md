# Plan for adr-047: the settings page is a set of category tabs, and a group of settings is a card

Task: t-6loml2-settings-layout. Branch: `se/t-6loml2-settings-layout`.
ADR: `docs/adr/adr-047-settings-page-tabs-and-groups.md` (Proposed).

## 1. The goal

The settings page throws every setting of the app into one page. It
is reorganised into category tabs, the settings of a category are
grouped, and each group sits in a card. The phone is the base layout
of the same page: one markup, one code path, no separate desktop and
mobile versions of this page.

The page today, measured on the dev instance with the committed
fixture (2026-12-15):

- 1440 by 900: the content column is 4,916 pixels tall, 24 cards.
- 390 by 844: the content column is 9,266 pixels tall, the same 24
  cards.

After the change, a tab is a few hundred pixels tall, and the tab
strip is the only thing that scrolls sideways on a phone.

## 2. The inventory: what the page holds today

Twenty-one fields come from the configuration document
(`GET /api/v1/user-config`), over five sections. Three cards and the
backup panel come from the page itself.

| Where it comes from | What it is | Fields |
|---|---|---|
| the page | Appearance: the theme (Light, Dark, System), stored on the device | - |
| the page | Account: the signed-in user, the Sign out button | - |
| the page | Run setup again (under the onboarding section today) | - |
| document, section `ntfy` | ntfy server URL, ntfy topic | 2 |
| document, section `recurrence` | Future occurrences kept per series | 1 |
| document, section `game` | Game layer | 1 |
| document, section `onboarding` | Onboarding completed, skipped, started at, completed at, current step (read only), attempts (read only) | 6 |
| document, section `focus` | Background: Default, plus one background per session category (work, learning, workout, family, personal, housework, break, sleep, play, other) | 11 |
| the backup panel | Download backup, Restore from backup | - |

## 3. The tab structure (the decision Gen approves)

Six tabs, by category. The tab is URL state (`?tab=`), the first tab
is the default and drops the parameter, an unknown tab falls back to
the first one.

| Tab | id | The groups (cards) in it | What is in the groups |
|---|---|---|---|
| General | `general` | Appearance | the theme toggle (device-local) |
| | | Account | the signed-in user, the Sign out button |
| | | Game layer | `game.enabled` |
| Notifications | `notifications` | ntfy server | `ntfy.url`, `ntfy.topic` |
| Focus | `focus` | Default background | `focus.background_url` |
| | | Category backgrounds | the ten `focus.background_<category>` fields |
| Tasks | `tasks` | Recurring tasks | `recurrence.default_materialized_future_count` |
| Setup | `setup` | Setup state | the six `onboarding.*` fields |
| | | Run setup again | the action that restarts the wizard |
| Data | `data` | Download backup | the download card of the backup panel |
| | | Restore from backup | the restore card of the backup panel |

Two names and one grouping are open to Gen:

- the "Tasks" tab holds one field. Folding it into General as a
  group "Recurring tasks" gives five tabs and a shorter strip on a
  phone. The plan assumes the six tabs above.
- the "Setup" tab holds the onboarding state. "Setup" is also the
  name of the wizard in the nav, so "Onboarding" is the other name
  it can have.
- the "Data" tab holds the backup tools. The tab can be called
  "Backup" instead, which keeps the old label.

The mapping from the document to the tabs is a registry of sections,
not a list of fields: a tab owns the sections it holds. A section no
tab owns lands in the General tab, in a group "Other settings", so a
new section in the API is never a setting the reader cannot reach.

## 4. The approach

### 4.1 The frame

One markup for both widths:

- the vendored `Tabs` from `webui/src/components/ui/tabs.tsx`;
- `orientation` from `useMediaQuery(LG_UP)`
  (`webui/src/hooks/use-media-query.ts`), so the tab list is a
  horizontal strip below `lg` and a vertical rail from `lg` up, which
  is where the app stops being a phone (ADR-042);
- the strip scrolls sideways in its own area on a phone, the way a
  wide element may scroll (`docs/webui-mobile-first.md`);
- the content of the tab sits beside the rail on a desktop and under
  the strip on a phone;
- the tab is URL state, so a tab is linkable and the back button
  works.

The fallback, if the orientation is the thing Gen does not want: a
horizontal strip of tabs at every width. The rest of the plan is the
same, and no viewport JavaScript is needed at all.

### 4.2 A group is a card, a setting is a row

- New component `SettingsGroup`: a `Card` with a `CardHeader` (the
  group title, an optional one-line description) and a `CardContent`
  that holds the group's settings.
- `ConfigField` loses its `Card` wrapper and becomes a row inside a
  group: the label, the control, the Save and Clear buttons, and one
  muted line with the effective value, the stored value, the layer
  and the path. The four words stay: they are the vocabulary of a
  setting.
- The rows are separated by a hairline (`divide-y`).
- The read-only fields (the onboarding state) show no editor, no
  Save and no Clear, as today.
- The backup panel keeps its two cards. They become the two groups
  of the Data tab and use the same group card.

### 4.3 The row's layout

- Base (phone): the label, the muted line, the control, the buttons,
  stacked, full width.
- From `sm`: the label and the muted line on the left in a fixed
  column, the control and the buttons on the right.
- The focus tab: the ten category backgrounds in one column on a
  phone, in two columns from `lg`.

### 4.4 The focus tab (the longest group)

The eleven background fields are the heaviest thing on the page. The
plan keeps the picker as it is, so the focus tab stays long. Two
changes are proposed and need Gen's word:

1. The custom URL input appears only when the user is in custom
   mode, and the preview is a small thumbnail beside the choice.
2. The ten category fields sit in a grid of tiles from `lg`: the
   category name, the thumbnail of the current choice, and the
   choice itself.

Without them the focus tab is roughly 2,500 pixels on a desktop.
With them it is a screen and a half.

## 5. The files and the areas touched

| File | What happens to it |
|---|---|
| `webui/src/routes/settings.tsx` | rewritten: the tab registry, the groups per tab, the URL state, the theme and sign out and run setup again as groups |
| `webui/src/lib/settings.ts` (new) | the pure part: the tab ids, the labels, the sections each tab owns, the tab a query string names |
| `webui/src/lib/settings.test.ts` (new) | the pure helpers |
| `webui/src/components/settings/SettingsGroup.tsx` (new) | the group card |
| `webui/src/components/ConfigField.tsx` | the card wrapper becomes a row |
| `webui/src/components/ConfigField.test.tsx` | the row's layout; the words it shows stay |
| `webui/src/components/BackgroundPicker.tsx` | the compaction, if it is approved |
| `webui/src/components/BackupPanel.tsx` | its two cards use the group card |
| `webui/src/routes/settings.test.tsx` | the tab structure: the groups of a tab, the tab in the URL, the fallback for an unknown tab |

Not touched: the API, the settings facade, the field specs, the
patch convention, the router, the nav registry, the setup wizard, the
Streamlit surface. No new npm dependency.

## 6. The steps

1. Start the dev instance and take the baseline pictures:
   `make dev-up`, then
   `make webui-shot ROUTE=/settings WIDTHS=360,390,768,1024,1280,1440`,
   and look at them. The picture of the page before the change is the
   reference for the picture after it.
2. Add `webui/src/lib/settings.ts`: the tab ids, the labels, the
   sections each tab owns, and the helper that reads the tab out of
   the query string.
3. Add `webui/src/components/settings/SettingsGroup.tsx`: the group
   card.
4. Reshape `ConfigField` into a row, and update
   `ConfigField.test.tsx`.
5. Compact `BackgroundPicker` (if approved), and its tests.
6. Rewrite `webui/src/routes/settings.tsx`: the six tabs, the groups,
   the URL state, the orientation from `useMediaQuery(LG_UP)`.
7. Make the backup panel's two cards use the group card.
8. Rewrite `webui/src/routes/settings.test.tsx` for the tab structure.
9. Run the gate: `make check`.
10. Look at the pictures again at every width, in light and in dark:
    `make webui-shot ROUTE=/settings WIDTHS=360,390,768,1024,1280,1440`.
11. Drive the interaction with `playwright-cli`: switch a tab at 390
    and at 1440, check the URL, the back button, a save and a clear.
12. Run the probes: `make webui-probe`.
13. Stop the dev instance: `make dev-down`.

## 7. The QA plan

The checks that must pass, in the repo:

```
make webui-typecheck     # tsc --noEmit
make webui-lint          # eslint
make webui-test          # vitest
make webui-build         # vite build into webui/dist
make check               # the Python gate and the SPA gate
```

`make check` runs the last four plus the Python gate, and it is the
gate the repository names. The boundary test
(`webui/src/boundaries.test.ts`) is part of `make webui-test`: the new
component lives under `webui/src/components/`, so it may import the
vendored layer, `lib/` and `api/`, and nothing above it.

The tests that change:

- `webui/src/routes/settings.test.tsx`: the document in the test has
  a `ntfy` field and a `game` field, and they land in different tabs
  now. The test enters a tab through the URL and asserts the field is
  not on another tab. New: the tab is URL state, an unknown tab falls
  back to the first one, and every tab renders its own groups.
- `webui/src/components/ConfigField.test.tsx`: the row's layout. The
  words ("Effective value", "Stored value", "Layer", "Path"), the
  label of the input, the Save and Clear buttons and the patch bodies
  stay as they are.
- `webui/src/lib/settings.test.ts` (new): the pure helpers.

The checks that are made by hand, per
`docs/webui-mobile-first.md` and `docs/webui-dev-workflow.md`:

- the checklist of the mobile first doc, item by item, at 360, 390,
  430, 768, 834, 1024, 1280, 1440, 1512 and 1920, in light and in
  dark;
- the tab strip scrolls sideways in its own area, and the page never
  scrolls sideways;
- the frame never scrolls (`make webui-probe`);
- every interactive target is at least 44 by 44 CSS pixels;
- the tab is in the URL, the back button works, and a tab survives a
  reload;
- a save and a clear still send the same patch as before
  (`{"ntfy": {"url": ...}}`, `{"ntfy": {"url": null}}`).

## 8. The risks

1. **The field row is the big change.** The page is not only a page
   change: the field card becomes a row, and the field's own test
   pins it. Budget for it, and keep the four words the field shows.
2. **Six tabs do not fit on a 360 pixel phone.** The strip scrolls
   sideways in its own area. The mobile first rule allows that for a
   wide element, but it has to be seen in the picture, and the active
   tab has to be reachable without hunting.
3. **The orientation is a viewport decision.** Resizing the window
   across `lg` swaps the rail for the strip. The tab stays selected,
   because it lives in the URL, and the reader loses nothing.
4. **The document can grow a section.** A section no tab owns lands
   in "Other settings" in the General tab, so nothing is lost, but
   the page does not know where it belongs. The registry is the place
   to fix that.
5. **The focus tab stays long** unless the picker is compacted. That
   is the one place where the change may not deliver what it
   promises, and it is why the compaction is in the plan.
6. **The onboarding state is noise.** The reader sees six fields of
   the app's own bookkeeping. They stay, because the document is the
   contract, and they get a tab of their own so they do not crowd the
   other categories.
7. **The old links break softly.** `?tab=config` and `?tab=backup`
   fall back to the first tab. A bookmark to the backup tools lands
   on General instead. If that matters, "Backup" can be kept as a tab
   id of its own.

## 9. What was done to get here (the investigation)

- The worktree was synced with `git fetch origin && git merge
  origin/master`: already up to date, no conflict.
- The page was measured on the dev instance with the committed
  fixture: 4,916 pixels tall at 1440 and 9,266 at 390, 24 cards, two
  tabs.
- The vendored `Tabs` was read: it takes an `orientation` prop and
  draws a vertical rail from it, so the rail needs no new primitive.
- `useMediaQuery` and `LG_UP` were read: the hook is there, and the
  calendar grid and the bulk sheet already use it.
- The `data-active:` variant was checked in the built CSS: it maps
  to `[data-state="active"]`, so the active tab of the vendored
  primitive is drawn correctly.
- The reference picture on Dribbble could not be fetched (the site
  answers with a bot challenge). The design here follows the
  description's own requirements: tabs by category, groups in cards,
  and one responsive page.

## 10. Not finished in this session

Nothing was implemented. The plan and the ADR are written, the dev
instance was started, measured and stopped, and no code was changed.
