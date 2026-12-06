# `sous-chef/view-model-imports`

A hook reads held rows through a data module, never the replica, Drizzle, a row type or an entity's internals.

## Reports

- A hook reads held rows through its entity's data module (`src/entities/<entity>/<entity>Data.ts`) or its feature's `offline/`, which return the app's types; never the replica, Drizzle or a row type.
- A hook reaches an entity through its data module (`src/entities/<entity>/<entity>Data.ts`) and takes its types from the entity's `domain/`; the entity's rows, documents, cache writers and write descriptors stay behind that module.
- With `transport`: This hook runs no transport: it imports neither Apollo nor `src/apollo`. A kit hook beside a component serves several features, so it takes the values their hooks and data modules return.

## Use instead

The entity's data module (`usePantryItem(id)`, `useOpenPantryItemBatch()`), which reads the replica and maps the row to the domain type, and sends the entity's writes.

## Why

A hook is a view model: it combines reads and actions for a screen. When it queries storage itself, or reaches past an entity's data module to its rows, documents or write descriptors, a storage or transport change edits every hook. Apollo stays allowed here for an online-only read until that read moves to the data layer (`docs/architecture.md` § Dependency rule). Its own rule ID rather than a `no-restricted-imports` or boundaries entry: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Options

Off unless the config sets it.

- `transport`: also refuses `@apollo/client` and `src/apollo`, for a hook that runs no transport of its own: a kit hook beside a component (`src/components/**/use*`, `src/screens/**/use*`), which serves several features and takes the values their hooks and data modules return.

## Exempt

Enabled for production hooks: a feature's `hooks/`, `src/hooks/` except `src/hooks/data/`, and a `use*.ts` beside a component. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/view-model-imports.js`](../../eslint/plugin/rules/view-model-imports.js) · spec: [`__tests__/lint/rules/view-model-imports.test.ts`](../../__tests__/lint/rules/view-model-imports.test.ts)
