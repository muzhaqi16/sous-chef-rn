# `sous-chef/store-access`

State is read through a named store hook or accessor; Zustand, `useAppStore` and a store's `getState`/`setState`/`subscribe` stay inside the store folders.

## Reports

- Zustand is imported only in a store folder: read state through a named hook from `#store/useAppStore`, so replacing the store library stops at the store.
- Call a named hook from `#store/useAppStore`, not `useAppStore(selector)` or `useStore(selector)`: the store's shape stays inside `src/store/`. Add the named hook there if none fits.
- Outside React, read or change state through a named reader or action exported by `#store`, not a store's `getState()`, `setState()` or `subscribe()`: those are Zustand's API, so a store swap would reach this file. Add one there if none fits.

## Use instead

In React, a named hook exported by `#store/useAppStore`. Outside React, a named reader or action exported by `#store` (`isOnline()`, `setUser(user)`), which reads `getState()` inside the store. Add one there if none fits.

## Why

A selector passed from a component couples it to the store's shape and to Zustand's API, and so does `useStore.getState().field` in a service; named hooks and accessors keep both inside the store, so a store change or a library swap edits `src/store/` only. The receiver is matched by name (`use…Store`, `storeApi`), so a store passed around under another name is not caught. Its own rule ID rather than a `no-restricted-imports` or boundaries entry: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Exempt

Enabled for production `src/` and `App.tsx`, except `src/store/` and a feature's `store/`. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/store-access.js`](../../eslint/plugin/rules/store-access.js) · spec: [`__tests__/lint/rules/store-access.test.ts`](../../__tests__/lint/rules/store-access.test.ts)
