# The shadcn/ui layer

The primitives in `webui/src/components/ui/` are vendored from
[shadcn/ui](https://ui.shadcn.com). The CLI writes the component source into
the repository and the repository owns it afterwards. There is no runtime
component library: the peer packages the vendored files import are the only
dependency.

The decision is recorded in
`docs/adr/adr-037-vite-react-spa-and-client-server-boundary.md`
(section 5).

> Copied from `genesis-template-python/docs/webui-shadcn.md` during the
> Vite + React SPA port (ADR-037). The template's
> `docs/arch/adr-008-shadcn-ui-primitives.md` is the same decision and is
> retargeted at ADR-037 here.

## What lives where

| Path | What it is |
|---|---|
| `webui/src/components/ui/` | The vendored primitives. Not hand-edited. |
| `webui/src/components/` | Application components. They own the behaviour. |
| `webui/src/providers/` | React context providers. |
| `webui/src/lib/utils.ts` | `cn`, the class name helper. |
| `components.json` | The CLI configuration. Style `radix-nova`, base `radix`. |

A file in `webui/src/components/ui/` is upstream code. It is not patched, it
is replaced by re-running the CLI. Application behaviour never goes in there.

## Adding a component

```
npx shadcn@latest add <name>
```

The file lands in `webui/src/components/ui/`. Read it before you use it. The
registry changes between versions and a component you added yesterday may
look different today.

The CLI installs the peer packages only when `init` ran in the same session.
Check `package.json` for what the new file imports, and add the missing
package with an exact version. `npm ci` and `vite build` are what catch a
missing one.

A component that carries application behaviour does not belong in the
vendored layer. It goes in `webui/src/components/`. `DataTable` and
`EmptyState` are the two examples the template ships.

## What the app draws on the vendored layer

The forms and the lists are built on the vendored components, so the
app does not draw its own version of what shadcn already draws.
ADR-055 decides it.

| Surface | The vendored component |
|---|---|
| A form field | `Field`, `FieldLabel`, `FieldDescription`, `FieldError` |
| A select | `Select` |
| A checkbox | `Checkbox`, in a horizontal `Field` |
| A list card | `Item` |
| An empty state | `Empty` |
| A search box | `InputGroup` |

The application keeps the behaviour and the app's own tokens. The
settings row (ADR-047) and the detail fact list (ADR-043) are the
app's, because their shapes are not a field and not a card.

## The alias

`@/` points at `webui/src/`. It is declared twice:

- `compilerOptions.paths` in `tsconfig.json`
- `resolve.alias` in `vite.config.ts`

There is no `baseUrl`. TypeScript 6 rejects it, and the paths resolve
against the tsconfig location without it.

Application code imports `cn` from `@/lib/utils`. The vendored files import
it from the `cn` package directly, which is what the CLI writes.

## The token map

The template's palette is expressed as shadcn's semantic tokens, so a
component added later matches the pages that are already there.

| shadcn token | Template token |
|---|---|
| `--background` | `--canvas` |
| `--foreground` | `--ink` |
| `--card`, `--popover` | `--panel` |
| `--card-foreground`, `--popover-foreground` | `--ink` |
| `--primary` | `--brand` |
| `--primary-foreground` | `--brand-ink` |
| `--secondary`, `--muted`, `--accent` | `--panel-muted` |
| `--muted-foreground` | `--ink-muted` |
| `--destructive` | `--danger` |
| `--border`, `--input` | `--line` |
| `--ring` | `--brand` |

The template keeps `--brand`, `--brand-ink`, `--danger` and `--success` as
the source values in `:root` and `.dark`. The shadcn tokens are derived from
them with `var()`, so a dark mode switch needs no second table. `--success`
has no shadcn token and stays a template token.

`webui/src/styles/index.css` holds both sets. The template tokens
(`bg-canvas`, `text-ink`, `border-line`) are for application code. The
shadcn tokens (`bg-background`, `text-foreground`, `border-border`) are what
the vendored files use.

## What is not vendored

| Piece | Why it is application code |
|---|---|
| `DataTable` | Sorting and filtering are application logic. |
| `EmptyState` | The shadcn `Empty` block is its shape; the component and its callers are the app's. |
| `Pill` | The chip of the app's own type scale. The shadcn `Badge` is `h-5` and `text-xs`, and the `Pill` has a `body` size that a `Badge` cannot hold. |
| `ToastProvider` | The shadcn `sonner` component needs `next-themes`, a second theme provider. |
| `StatusBadge` | It carries the template's neutral, brand, success and danger tones. |

The shadcn `sidebar` block is not used either. It is a whole navigation
system with its own context, and the template builds the drawer from the
shadcn `Sheet` instead. The block stays in the registry for a project that
wants it.

## Re-running the CLI on purpose

`init` is a one-time step. It rewrites `webui/src/styles/index.css` and
would clobber the template palette, so it is not re-run on a project that
already has `components.json`.

To pick up upstream changes to a vendored component, run the add command
again for that one component, read the diff, and commit it. The vendored
files are committed, so the build and the gate never need the CLI and never
need the registry.

```
npx shadcn@latest add button
git diff webui/src/components/ui/button.tsx
```

The CLI version moves. The vendored files are the source of truth until
someone deliberately upgrades them.
