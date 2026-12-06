# `sous-chef/support-imports`

Support code (utils, types, constants, context, navigation, config, i18n, styles, theme) imports no storage, transport or generated module.

## Reports

- Support code takes the app's types from `domain/`, never a generated or GraphQL module: the data layer maps generated types to the domain's.
- Support code never imports Apollo: transport stays in the data layer (`src/apollo/`, a feature's `offline/` and `graphql/`, an entity's data module).
- Support code never reaches storage or the data layer's internals: it takes the app's values as arguments, or reads through an entity's data module (`src/entities/<entity>/<entity>Data.ts`).
- With `appClient`: Support code never imports the app's Apollo client (`#app/apolloClient`): a hook or the entity's data module reads and writes through it and hands back the app's values.

## Use instead

Types from `src/domain/` or a feature's or entity's `domain/`; values passed in by the caller; a read through an entity's data module where support code runs in React (a context, a navigator).

## Why

A formatter or a shared type that names a generated type carries the API's shape into every screen that calls it, past `presentation-imports`: the review of the pantry example found `formatQuantity` and `src/types` doing so. Holding support code to the same bans as presentation keeps a storage or transport change inside the data layer. Its own rule ID: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Options

Off unless the config sets it.

- `appClient`: also refuses the app's Apollo client, `#app/apolloClient`, which the composition root builds.

## Exempt

Enabled for production files under `src/utils/`, `src/types/`, `src/constants/`, `src/context/`, `src/navigation/`, `src/config/`, `src/i18n/`, `src/styles/` and `src/theme/`, a feature's `utils/` and its `types.ts`. The data layer, the composition root (`src/app/`, `src/bootstrap/`), the device adapters (`src/native/`, `src/platform/`, `src/services/`) and the stores are not support code. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/support-imports.js`](../../eslint/plugin/rules/support-imports.js) · spec: [`__tests__/lint/rules/support-imports.test.ts`](../../__tests__/lint/rules/support-imports.test.ts)
