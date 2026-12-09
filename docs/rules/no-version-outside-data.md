# `sous-chef/no-version-outside-data`

A component or hook never reads or passes the version lock; the data layer holds it.

## Reports

- A component or hook never reads or passes `version`: a write takes ids and values and the data layer reads the lock when it sends; a write that must catch a change made while the person looked takes the `Seen` token its data module mints with `see(record)` from the read the person looks at.

## Use instead

A write that takes ids and values. For a change made while the person looked, the opaque `Seen` token the data module mints with `see(record)` from the read the person looks at, and opens with `openSeen(seen, id)` when it sends.

## Why

`version` is the server's optimistic lock, a storage and transport detail. Passed through the UI it ties screens to the sync protocol, and a stale one sent from a spread is easy to miss. Its own rule ID rather than a `no-restricted-imports` or boundaries entry: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Options

Off unless the config sets them.

- `computed`: also reads a computed key that spells `version` out: `row['version']`, `` row[`version`] ``, `{ ['version']: 3 }`.
- `lockTyped`: with type information, skips a `version` no number can be (a device's, an app's or a schema's string, `DeviceInfo.version`), since the lock is a number. Without a program every `version` is still reported.

## Exempt

Enabled for production components, screens and hooks (the scopes of `presentation-imports` and `view-model-imports`). Matches a property named `version` read, written, destructured or declared, by its name only unless `lockTyped` is set. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/no-version-outside-data.js`](../../eslint/plugin/rules/no-version-outside-data.js) · spec: [`__tests__/lint/rules/no-version-outside-data.test.ts`](../../__tests__/lint/rules/no-version-outside-data.test.ts)
