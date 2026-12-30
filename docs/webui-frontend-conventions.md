# Frontend conventions

Where a piece of frontend code belongs, and where a piece of state belongs.
The decision is recorded in
`docs/adr/adr-037-vite-react-spa-and-client-server-boundary.md`
(section 4).

> Copied from `genesis-template-python/docs/webui-frontend-conventions.md`
> during the Vite + React SPA port (ADR-037). The template's
> `docs/arch/adr-009-frontend-state-placement.md` is the same decision and
> is retargeted at ADR-037 here.

This guide is for the agent that writes the next page.

## The buckets

The SPA has nine buckets. Each one has a path and a job.

| Bucket | Path | Holds |
|---|---|---|
| Server state | `webui/src/api/` | TanStack Query hooks, one typed key per query |
| Linkable state | the URL query string | filters, search terms, the active tab |
| Local state | `useState` in the owning component | open and closed, the selected row, a form draft |
| App-global state | `webui/src/providers/` | theme, the collapsed rail, the open drawer, toasts |
| Pure helpers | `webui/src/lib/` | functions and constants, no React |
| Hooks | `webui/src/hooks/` | reusable hooks that read no provider |
| Pages | `webui/src/routes/` | one file per route |
| Application components | `webui/src/components/` | reusable pieces that are not pages |
| Vendored components | `webui/src/components/ui/` | the shadcn layer, no application logic |

`webui/src/hooks/` does not exist yet. It is created on first use.

The detail of an entity is one shared component, specialised per
entity: `webui/src/components/detail/` holds the shared frame
(`EntityDetail`, its list of facts and its sections), and each
entity's own panel sits in the entity's bucket
(`components/tasks/`, `components/contacts/`, `components/projects/`,
`components/journal/`). ADR-043 decides it.

## Where the state goes

| State | Where |
|---|---|
| Data from the API | TanStack Query, a hook in `webui/src/api/queries.ts` |
| Filters, search, the active tab, the page | the URL query string |
| Open and closed, the selected row, a form draft | `useState` in the owning component |
| Theme, the collapsed rail, the open drawer, toasts | a provider in `webui/src/providers/` |
| A derived value with no React in it | `webui/src/lib/` |

## The decision flow

Run it in order when a piece of state has no obvious home.

1. Is it data from the API? Put it in a query hook in `webui/src/api/queries.ts`.
2. Should a URL show it, so the page can be shared? Put it in the query string.
3. Does only this page or component care? Put it in `useState` there.
4. Do two unrelated parts of the tree need it, and is it neither server nor URL state? Put it in a provider in `webui/src/providers/`.
5. Is it a pure function or constant with no React in it? Put it in `webui/src/lib/`.
6. Is it a reusable visual piece? Put it in `webui/src/components/`, or in `webui/src/components/ui/` if it is a vendored shadcn component.

Step 4 is the only one that is a judgement call, and it has a test. A provider is created only when all three of these hold.

- The state is needed by two or more unrelated parts of the tree.
- It is not server state.
- It is not linkable state.

Anything else stays local.

## The list page owns its default filter

A list page that filters by a status starts with a default (the open
statuses), and it writes that default into the URL on the first
render. The URL therefore always says what the list is showing, and
a shared link restores the list as it was. The default lives in the
page, not in the API: the pickers and the wizard want the closed
records too.

The status filter of a list is a multi-select, and "every status" is
a marker in the URL only (`status=all`). It never reaches the API.
New list pages use the multi-select; the series page is the known
single-select exception (`StatusFilterPanel`), and it keeps it until
it is brought to parity.

## A form field is a `Field`

A form field is the shadcn `Field` family, and not a hand-built
block: a `Field` holds the `FieldLabel`, the control, and a
`FieldDescription` or a `FieldError` when the field has one. The
label is a `FieldLabel` and never a bare `Label`, and the
`<div className="space-y-1.5">` that used to wrap a label and a
control is gone: the `Field` owns the spacing.

Three labels are the app's own and are recorded as exceptions in
ADR-059: the focus session card's label above its select, and the
two labels that wrap a checkbox in a filter row (a filter row is a
list row, not a field).

The same rule for the other controls. A select is the vendored
`Select`, a checkbox is the vendored `Checkbox` inside a horizontal
`Field`, a list card is the shadcn `Item`, an empty state is the
shadcn `Empty`, and a search box is the vendored `InputGroup`.
ADR-059 decides it.

Two shapes stay the app's, because they are not a field and not a
card: the settings row (ADR-047 pins its two-column shape) and the
detail fact list (a `<dl>` of label and value, ADR-043).

## The provider rules

- One file per provider.
- The context object is not exported. The hook is.
- The hook throws a clear error when it is used outside its provider.
- A provider never fetches, never reads the URL, and never holds a form draft.
- A provider is not a god object. Theme, toast and layout are three providers, not one.

## What must never go in a context

- Server data. A context that holds it duplicates the react-query cache and adds a second staleness rule. It is always wrong.
- URL state. The URL is already the home for it.
- A form draft. The component that owns the form owns the draft.
- State only one component uses. That component becomes untestable in isolation.
- Anything that would make a component need a provider to be rendered at all.

## The import direction

The layers may import downwards. They never import upwards.

| Layer | May import |
|---|---|
| `routes/` | `components/`, `components/ui/`, `providers/`, `api/`, `lib/` |
| `components/` | `components/ui/`, `providers/`, `api/`, `lib/` |
| `providers/` | `components/ui/`, `lib/` |
| `api/` | `lib/` |
| `lib/` | nothing from the application |

`lib/` is a leaf, the same rule the Python `utils/` package gets.

`components/ui/` is a leaf too. It imports npm packages, `@/lib/utils` and the other vendored components, and nothing else from the application.

The files at the root of `webui/src/` are the composition layer: the entry point, the shell, the router and the nav registry. `routes/` and `components/` may import them.

## Worked examples

**The theme.** A provider. The top bar and the settings page both read it, and neither is above the other.

**The toast.** A provider. Any component can raise one, and the toast stack has to live above all of them.

**The collapsed rail.** A provider. The top bar and the sidebar both touch it, and they are siblings in the tree.

**The settings tab.** URL state. The page has to be linkable, and the tab is already in the query string.

**The endpoint filter.** Local state plus URL state. The text in the box is local state. A filter that belongs in a shared link is query string state.

**The API health probe.** Server state. It goes through react-query, with a typed key, and the query owns the refresh interval.

**The date formatter.** A pure helper in `lib/`. It has no React in it, so it has no business in a provider or a hook.

## The enforcement

`webui/src/boundaries.test.ts` walks `webui/src`, reads the import specifiers and fails when a file imports from a layer above it. It is the frontend counterpart of `tests/test_plugin_boundary.py`. It needs no new dependency.

The state half of this guide is not a test. It is a review rule, and it is short enough to apply in review.
