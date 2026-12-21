# `sous-chef/local-write-is-deterministic`

A row mutator's `apply` reads only its write and the rows it edits.

## Reports

In a row mutator's module (a feature's `offline/localWrites.ts`, an entity's `*Writes.ts`, the kernel's `sharedWrites.ts` and `rowRemovals.ts`, and `src/replica/entityFieldsMutator.ts`), inside `apply` and inside a function whose first parameter is its `RowEdit`:

- `new Date`, `Date.*`, `todayKey`, `generateEntityId`, `generateId` or `requirePlatform`;
- anything imported from a store folder (`#store/*`, a feature's `store/`): an accessor, a named hook or the store itself.

With `runsInApply`, the same anywhere in the file. The config sets it for the helper modules `apply` runs through, such as `src/entities/pantryItem/packageRows.ts`; a new one is added to that list.

## Use instead

Read an outside value once in `capture`, take it from `write.inputs` in `apply`, and hand it to a helper as an argument.

## Why

`apply` re-runs whenever the server's copy under it changes, and after a restart, so a value read inside it changes under the write (`src/replica/__tests__/rowWrites.test.ts`).

## Exempt

`capture`, which runs once as the write is made, and `commit`, which runs once as its answer lands.

Source: [`eslint/plugin/rules/local-write-is-deterministic.js`](../../eslint/plugin/rules/local-write-is-deterministic.js) · spec: [`__tests__/lint/rules/local-write-is-deterministic.test.ts`](../../__tests__/lint/rules/local-write-is-deterministic.test.ts)
