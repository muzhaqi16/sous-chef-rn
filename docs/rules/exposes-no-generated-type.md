# `sous-chef/exposes-no-generated-type`

A component's props and what a component's module, a hook or a data module exports carry no generated type.

## Reports

- `` `{{name}}` takes {{type}} from {{file}} in its props ``: a component takes the app's types from `domain/`; the data layer maps generated rows, fragments and enums to them, so a storage or transport change stops there.
- `` `{{name}}` takes {{type}} from {{file}} ``: what a component's module, a hook or a data module exports takes the app's types from `domain/`, so its caller never holds a generated row, fragment or enum.
- `` `{{name}}` hands back {{type}} from {{file}} ``: what a component's module, a hook or a data module exports returns the app's types from `domain/`, mapped inside the data layer, so a storage or transport change stops there.
- With `exportForms`: `` `{{name}}` is or holds {{type}} from {{file}} ``: a type a component's module, a hook or a data module exports is the app's, written in `domain/`, so its importer never holds a generated row, fragment or enum.

A type counts as generated when it, or anything it holds within three steps (a union member, a type argument, a property or callback of the app's own object types), is declared in a `*.generated.ts` file or `src/graphql/generated/`. Library types are not walked into, except through their type arguments.

## Use instead

The app's types from a feature's or entity's `domain/` (`PantryItem`, `PantryItemBatch`, the domain's `UnitType`), returned by the entity's data module (`usePantryItem(id)`), which maps the stored row to them. A generated enum the app reads gets a string union of its own in `domain/`; the generated union is assignable to it, so the data layer passes it through.

## Why

`presentation-imports`, `view-model-imports` and `support-imports` see only imports. A hook that returns a stored row hands its type to every component that renders it with no import in sight (`ReturnType<typeof useStackRow>`), and a component whose props name a fragment's shape is coupled to the transport the same way. This rule reads the types at the boundary instead. Its own rule ID: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Options

Off unless the config sets them.

- `exportForms`: reads every way a module exports, not only `export function` and `export const`: an export list (`export { useBatch as useHeldBatch }`), an anonymous default export (named after its file), each function an exported object holds (`export const batches = { get }`), and an exported type alias or interface (`export type Batch = PantryItemBatchRow`).
- `copiedShapes`: also reports a shape copied from a generated type, whose properties are the generated type's own: `Pick`, `Omit`, `Partial` and the other mapped types behind an alias, a spread of a row, an `interface` that `extends` one.

## Exempt

Enabled for production components and screens (a feature's `screens/`, `components/`, `ui/` and `context/`, `src/components/`, `src/screens/`), hooks (a feature's `hooks/`, `src/hooks/` except `src/hooks/data/`, a `use*.ts` beside a component) and entity data modules (`src/entities/<entity>/<entity>Data.ts`). Without `exportForms` only `export function` and `export const` are read; what is not exported is never read, since inside the data layer generated types are how mapping is written. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/exposes-no-generated-type.js`](../../eslint/plugin/rules/exposes-no-generated-type.js) · spec: [`__tests__/lint/typedRules/exposes-no-generated-type.ts`](../../__tests__/lint/typedRules/exposes-no-generated-type.ts)
