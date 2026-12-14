# `sous-chef/local-write-is-deterministic`

A row mutator's `apply` reads only its write and the rows it edits.

## Reports

Inside `apply` in a row mutator (a feature's `offline/localWrites.ts`, an entity's `*Writes.ts`, the kernel's `sharedWrites.ts` and `rowRemovals.ts`, and `src/replica/entityFieldsMutator.ts`):

- `new Date`, `Date.*`, `generateEntityId`, `generateId` or `requirePlatform`;
- a store read (`useStore`, `storeApi`).

## Use instead

Read an outside value once in `capture` and take it from `write.inputs`.

## Why

`apply` re-runs whenever the server's copy under it changes, and after a restart, so a value read inside it changes under the write (`src/replica/__tests__/rowWrites.test.ts`).

## Exempt

`capture`, which runs once as the write is made, and `commit`, which runs once as its answer lands.

Source: [`eslint/plugin/rules/local-write-is-deterministic.js`](../../eslint/plugin/rules/local-write-is-deterministic.js) · spec: [`__tests__/lint/rules/local-write-is-deterministic.test.ts`](../../__tests__/lint/rules/local-write-is-deterministic.test.ts)
