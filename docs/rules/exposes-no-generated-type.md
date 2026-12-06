# `sous-chef/exposes-no-generated-type`

A component's props and what a component's module, a hook or a data module exports carry no generated type.

## Reports

- `` `{{name}}` takes {{type}} from {{file}} in its props ``: a component takes the app's types from `domain/`; the data layer maps generated rows, fragments and enums to them, so a storage or transport change stops there.
- `` `{{name}}` takes {{type}} from {{file}} ``: what a component's module, a hook or a data module exports takes the app's types from `domain/`, so its caller never holds a generated row, fragment or enum.
- `` `{{name}}` hands back {{type}} from {{file}} ``: what a component's module, a hook or a data module exports returns the app's types from `domain/`, mapped inside the data layer, so a storage or transport change stops there.

A type counts as generated when it, or anything it holds within three steps (a union member, a type argument, a property or callback of the app's own object types), is declared in a `*.generated.ts` file or `src/graphql/generated/`. Library types are not walked into, except through their type arguments.

## Use instead

The app's types from a feature's or entity's `domain/` (`PantryItem`, `PantryItemBatch`, the domain's `UnitType`), returned by the entity's data module (`usePantryItem(id)`), which maps the stored row to them. A generated enum the app reads gets a string union of its own in `domain/`; the generated union is assignable to it, so the data layer passes it through.

## Why

`presentation-imports`, `view-model-imports` and `support-imports` see only imports. A hook that returns a stored row hands its type to every component that renders it with no import in sight (`ReturnType<typeof useStackRow>`), and a component whose props name a fragment's shape is coupled to the transport the same way. This rule reads the types at the boundary instead. Its own rule ID: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Exempt

Enabled for production components and screens (a feature's `screens/`, `components/`, `ui/` and `context/`, `src/components/`, `src/screens/`), hooks (a feature's `hooks/`, `src/hooks/` except `src/hooks/data/`, a `use*.ts` beside a component) and entity data modules (`src/entities/<entity>/<entity>Data.ts`). Only exported functions are read: inside the data layer and behind an export, generated types are how mapping is written. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/exposes-no-generated-type.js`](../../eslint/plugin/rules/exposes-no-generated-type.js) · spec: [`__tests__/lint/typedRules/exposes-no-generated-type.ts`](../../__tests__/lint/typedRules/exposes-no-generated-type.ts)
