# `sous-chef/presentation-imports`

A component or screen imports no storage, transport or generated module.

## Reports

- A component takes the app's types from `domain/`, never a generated or GraphQL module: the data layer maps generated types to the domain's.
- A component never imports Apollo: the hook that owns the read (its view model) runs it and hands the component the app's values.
- A component never reaches the data layer: it reads through its entity's data module (`src/entities/<entity>/<entity>Data.ts`) or a hook, which hand it the app's types.
- With `appClient`: A component never imports the app's Apollo client (`#app/apolloClient`): a hook or the entity's data module reads and writes through it and hands back the app's values.

## Use instead

An entity's data module (`usePantryItem(id)` from `pantryItemData.ts`) or a hook (`hooks/`, or a `use*.ts` beside the component), each returning the app's values; types from a feature's or entity's `domain/`. A hook is written where it adds logic, never as a pass-through.

## Why

Screens took row and fragment types and read storage directly, so moving the offline data to SQLite edited 262 screen and component files. With presentation on the app's own types, a change of storage or transport stops at the data layer and the hooks. Its own rule ID rather than a `no-restricted-imports` or boundaries entry: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Options

Off unless the config sets it.

- `appClient`: also refuses the app's Apollo client, `#app/apolloClient`, which the composition root builds.

## Exempt

Enabled for production components and screens: a feature's `screens/`, `components/`, `ui/` and `context/`, `src/components/` and `src/screens/`. A `use*.ts` there is a hook and is held by `view-model-imports` instead. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/presentation-imports.js`](../../eslint/plugin/rules/presentation-imports.js) · spec: [`__tests__/lint/rules/presentation-imports.test.ts`](../../__tests__/lint/rules/presentation-imports.test.ts)
