# 042. The add task form is a side panel on the desktop, and the page is the deep link

## Context

The add task form is a page. It lives at `/tasks/new`, and every
page that carries an add task button navigates there: the tasks page,
the project detail page, and the phone's capture button in the bottom
bar. The URL is the artefact, the page has room for the nine fields of
the form, and the back link points at the list the reader came from,
with its filters.

That design has a cost the reader pays on every capture. The click
leaves the page the reader was on. The list they had filtered, sorted
and paged is gone from the screen, and they come back to it through a
back link, or they do not come back at all. The form is the easiest
thing in the app to open and the most expensive place to open it from.

The form was a page and not a dialog on purpose. The route says so:

> A page, not a dialog: the form has nine fields, and a dialog that
> has to scroll is a page wearing a costume.

That reasoning holds for a centred dialog on a phone, where the form
is about 940 pixels tall and the visible area is about 844. It does not
hold for a side panel on a desktop, where the panel is the full height
of the frame, is wide enough for the form's two column groups, and can
hold a header and a footer that do not scroll.

Three things in the repository already point at the answer.

- The shell has a desktop and it starts at `lg`. The navigation is a
  drawer below `lg` and a rail from `lg` up, the top bar arrives with
  the rail, and the phone's capture button in the bottom bar is
  `lg:hidden`. `lg` is where the app stops being a phone.
- The vendored shadcn layer already has a `Sheet`, and the phone's
  navigation drawer is built from it. A `Sheet` with `side="right"` is
  a side panel, and the primitive is already in the tree.
- The bulk action surface already changes its placement with the
  viewport (`useMediaQuery`), so the app has a precedent for one
  surface with two placements.

The conventions (`docs/webui-frontend-conventions.md`) say that open
and closed is local state in the owning component, and that linkable
state is the query string. A panel that opens over the page it was
opened from is open and closed state. It is not a route and it is not
a provider.

## Decision

We will open the add task form in a side panel on the desktop, and we
will keep the page.

### 1. From `lg` up, the add task button opens a side panel

The button opens a right side panel over the page it was pressed on.
The panel holds the add task form, the same `TaskForm` component the
page holds. The reader's page, its filters, its sort and its scroll
position are still there behind the panel, and they are still there
after it closes.

`lg` is the breakpoint because `lg` is the desktop in this app: it is
where the rail replaces the drawer and where the phone's capture
button disappears. The panel is therefore the only add task affordance
on a desktop, and there is no second one to disagree with it.

### 2. The page stays, and it stays the deep link

`/tasks/new` remains a route. It is shareable, it is what a bookmark
points at, and it is what the phone opens. The panel carries a
subtle link that opens the page with the same `returnTo` and `project`
parameters the button carried before, so the page is always one click
away from the panel and always carries the context of where it was
opened from.

Nothing is removed. The route table is unchanged.

### 3. Below `lg` nothing changes

Every add task affordance below `lg` navigates to `/tasks/new`, exactly
as it does today: the phone's capture button in the bottom bar, and
the page's own add task button on the pages that carry one. The panel
is not a phone surface, and the phone keeps the page.

### 4. One form, two surfaces

The panel renders the `TaskForm` component. The form is never copied
into the panel, and the panel never renders a second form of its own.
The form's fields, its validation, its mutation and its toast are the
same code in both surfaces.

### 5. The panel is an application component, and its state is local

The panel is an application component under `webui/src/components/`.
It is not a vendored primitive (the vendored layer carries no
application behaviour, ADR-037 section 5) and it is not a provider
(the conventions create a provider only for state that two unrelated
parts of the tree need, and the panel's open and closed state is
needed by one page).

The panel's scrollbar is inside the panel. ADR-039 is unchanged: the
frame never scrolls, the content column never scrolls sideways, and a
wide element scrolls in its own area. The panel is one more element
with its own scroller, and it is an overlay, so it adds no scrollbar
to the frame.

### 6. The pattern this establishes

A create form that fits a side panel opens in one on the desktop, and
the page that holds it stays as the deep link and as the phone's
surface. This ADR decides it for the task form. It does not decide it
for the other create surfaces: the contact form, the project form and
the journal editor keep the placements they have until they are looked
at.

## Status

Accepted (Gen approved the PR carrying this ADR, 2026-12-13)

## Consequences

Positive:

- The reader keeps their place. The list they had filtered and sorted
  is behind the panel and is still there after it closes.
- The form is still a form. It is the same component, so a change to
  the fields is a change in both places.
- The page is untouched. The deep link, the back link, the phone and
  the "open in a new tab" all still work.
- The panel is a primitive the repository already owns. No new
  dependency, and no new pattern in the vendored layer.

Negative:

- The add task flow now has two surfaces, and the two can drift. The
  mitigation is that both render the same `TaskForm`, and the page
  keeps its own header and back link while the panel has its own
  header and footer.
- The form's groups are laid out with viewport breakpoints, so inside
  a 512 pixel panel the date fields are two columns at a desktop
  width. The panel is wide enough for them, and the picture is looked
  at.
- The panel needs its own actions: a submit button that submits a
  form outside itself, and the busy state that goes with it. The form
  grows three small, documented properties for it.
- A reader on a tablet sees two add task affordances that behave the
  same way, and a reader on a desktop sees one.

Neutral:

- The route table is unchanged, and `/tasks/new` is still the route
  the panel's link opens.
- The panel's open and closed state is local state in the page, so the
  browser's back button does not close it. It closes on cancel, on
  submit, on escape and on a click outside it.
- The phone's capture button is untouched. It opens the page, as it
  does today.

## References

- ADR-037: the Vite and React SPA. The buckets, the import direction
  and the mobile first rule are decided there. This ADR places one
  form in two surfaces.
- ADR-039: the app frame never scrolls. The panel's scroller is
  inside the panel, and the frame is unchanged.
- `docs/webui-frontend-conventions.md`: open and closed is local
  state; linkable state is the query string; the vendored layer is
  upstream source.
- `docs/webui-mobile-first.md`: the breakpoints, and `lg` as the
  desktop.
- `docs/webui-shadcn.md`: the vendored primitive layer and the `Sheet`.
- `webui/src/routes/task-new.tsx`: the page that stays.
- `webui/src/components/tasks/TaskBulkSheet.tsx`: the surface that
  already picks its placement with the viewport.
