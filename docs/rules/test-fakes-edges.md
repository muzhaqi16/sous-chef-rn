# `sous-chef/test-fakes-edges`

Outside the data layer a test fakes only the device and network, never Apollo.

## Reports

- Outside the data layer a test checks behaviour over the in-memory replica and a fake server (`docs/development.md` § Testing), never an Apollo mock: what the person sees, what a hook returns, or what the server received.

## Use instead

The in-memory replica and memory platform, seeded through builders, with a fake server for sending (`docs/development.md` § Testing).

## Why

Tests that mocked Apollo per operation and asserted its cache were 54% of the lines the SQLite move changed. A test that fakes only the device and network describes what the app does, so a storage or transport change does not rewrite it. Its own rule ID rather than a `no-restricted-imports` or boundaries entry: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Exempt

Enabled for test files outside the data layer: tests under `src/replica/`, `src/apollo/`, `src/graphql/`, `src/entities/`, a feature's `offline/`, `cache/` and `graphql/`, `src/hooks/data/`, `src/hooks/apollo/`, `__tests__/apollo/`, `__tests__/graphql/` and `__tests__/helpers/` may still use Apollo's. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/test-fakes-edges.js`](../../eslint/plugin/rules/test-fakes-edges.js) · spec: [`__tests__/lint/rules/test-fakes-edges.test.ts`](../../__tests__/lint/rules/test-fakes-edges.test.ts)
