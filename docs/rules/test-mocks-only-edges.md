# `sous-chef/test-mocks-only-edges`

Outside the data layer a test mocks only an edge, never the app's own feature, entity or hook modules.

## Reports

- Outside the data layer a test runs the app's own modules and fakes only its edges: seed the device through the builders (`#/test-utils/builders/*`), render with `renderOnDevice` / `renderHookOnDevice`, and answer the network with `EdgeServer`. A mock of a feature, entity or hook module checks the mock. Native modules, navigation and the clock stay mockable.

The module a `jest.mock`, `jest.doMock`, `jest.requireActual`, `jest.requireMock` or `jest.createMockFromModule` names counts by where it resolves, so an alias and a relative path are the same module.

## Use instead

Seed what the hook would read through the builders (`aPantry`, `anAccount`, …) and render on the device; a write's outcome is what `EdgeServer` received. A setting a hook reads comes from the account's row (`anAccount({ readsIn: 'IMPERIAL' })`), not a mocked settings hook.

## Why

`test-fakes-edges` keeps Apollo and the replica out of a behaviour test, but a test that mocks the feature hook or the entity's data module above them skips the same layers: it checks what the mock returns, and a change to the data module's shape rewrites the mock in every test that made one. Faking only the device and the network keeps a test on what the app does. A transport mock (`src/apollo`, `src/graphql`, a generated document) is `test-fakes-edges`' finding, not this rule's. Its own rule ID: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Exempt

Enabled for test files outside the data layer, the scope of `test-fakes-edges`. A module outside `src/features/`, `src/entities/` and `src/hooks/` (a native module, `react-native*`, `src/native/`, `src/services/`, `src/utils/environment`), and `src/hooks/navigation/` and `src/hooks/performance/`, may be mocked; `jest.unmock` is allowed. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/test-mocks-only-edges.js`](../../eslint/plugin/rules/test-mocks-only-edges.js) · spec: [`__tests__/lint/rules/test-mocks-only-edges.test.ts`](../../__tests__/lint/rules/test-mocks-only-edges.test.ts)
