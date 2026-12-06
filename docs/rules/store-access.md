# `sous-chef/store-access`

State is read through a named store hook or accessor; Zustand, `useAppStore` and a store's `getState`/`setState`/`subscribe` stay inside the store folders.

## Reports

- Zustand is imported only in a store folder: read state through a named hook from `#store/useAppStore`, so replacing the store library stops at the store.
- Call a named hook from `#store/useAppStore`, not `useAppStore(selector)` or `useStore(selector)`: the store's shape stays inside `src/store/`. Add the named hook there if none fits.
- Outside React, read or change state through a named reader or action exported by `#store`, not a store's `getState()`, `setState()` or `subscribe()`: those are Zustand's API, so a store swap would reach this file. Add one there if none fits.
- With `importedStore`: A store itself (`useAppStore`, a feature's `use…Store`) is imported only in a store folder: import the named hook or accessor that reads what you need, and add it to the store if none fits.

## Use instead

In React, a named hook exported by `#store/useAppStore`. Outside React, a named reader or action exported by `#store` (`isOnline()`, `setUser(user)`), which reads `getState()` inside the store. Add one there if none fits.

## Why

A selector passed from a component couples it to the store's shape and to Zustand's API, and so does `useStore.getState().field` in a service; named hooks and accessors keep both inside the store, so a store change or a library swap edits `src/store/` only. The receiver is matched by name (`use…Store`, `storeApi`), so a store passed around under another name is caught only with `importedStore`, at its import. Its own rule ID rather than a `no-restricted-imports` or boundaries entry: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Options

Off unless the config sets it.

- `importedStore`: refuses importing a store itself (`useAppStore`, `useStore`, a feature's `use…Store`, `storeApi`) outside the store folders, however it is then named or used: `import { useAppStore as useS }`, `const { getState } = useAppStore`, and a feature store called with a selector (`useBarcodeScannerStore(s => s.isScanning)`), which the call check does not match. Each call and `getState`/`setState`/`subscribe` is still reported beside the import, so a new use in a file already suppressed raises its count.

## Exempt

Enabled for production `src/` and `App.tsx`, except `src/store/` and a feature's `store/`. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/store-access.js`](../../eslint/plugin/rules/store-access.js) · spec: [`__tests__/lint/rules/store-access.test.ts`](../../__tests__/lint/rules/store-access.test.ts)
