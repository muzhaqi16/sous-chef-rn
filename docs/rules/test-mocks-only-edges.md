# `sous-chef/test-mocks-only-edges`

Outside the data layer a test fakes only an edge (the network, the clock, native modules, platform ports, the device locale), never another module of the app, nor React Navigation.

## Reports

- Outside the data layer a test runs every module of the app and fakes only its edges: the network (`EdgeServer`), the clock, `src/native/`, `src/platform/` and `src/utils/deviceLocale`. Seed the device through the builders (`#/test-utils/builders/*`) and render with `renderOnDevice` / `renderHookOnDevice`. What `jest.setup.js` fakes for every test (Environment, Telemetry, toasts, alerts) is adjusted with `jest.mocked(…)`, never mocked again. A mock of the app's own module checks the mock.
- React Navigation runs for real in a test (https://reactnavigation.org/docs/testing/): render with `renderOnDevice`, `renderScreenOnDevice` or `renderTabOnDevice`, put a `standIn` where the subject navigates, and assert the screen that shows. A mock of the navigator checks the mock.

The module a `jest.mock`, `jest.doMock`, `jest.requireActual`, `jest.requireMock` or `jest.createMockFromModule` names counts by where it resolves, so an alias and a relative path are the same module.

## Use instead

Seed what the hook would read through the builders (`aPantry`, `anAccount`, …) and render on the device; a write's outcome is what `EdgeServer` received. Where the subject navigates, register a `standIn` in `screens` and assert `standInText(name, params)` is visible. A setting a hook reads comes from the account's row (`anAccount({ readsIn: 'IMPERIAL' })`), not a mocked settings hook. An id the app mints is read from what `EdgeServer` received or what the screen shows, not fixed by a mocked generator. `Icon` renders over the vector-icons mock, which already fakes the glyph.

## Why

`test-fakes-edges` keeps Apollo and the replica out of a behaviour test, but a test that mocks the feature hook or the entity's data module above them skips the same layers: it checks what the mock returns, and a change to the data module's shape rewrites the mock in every test that made one. Faking only the device and the network keeps a test on what the app does: _Software Engineering at Google_ (ch. 13) prefers the real implementation, and takes a double only where the real one is slow, nondeterministic or can't run, which is what each edge is. A transport mock (`src/apollo`, `src/graphql`, a generated document) is `test-fakes-edges`' finding, not this rule's. Its own rule ID, so a file-scoped override in `eslint/project.js` lifts this rule alone.

## Exempt

Enabled for test files outside the data layer, the scope of `test-fakes-edges`. A module outside `src/` (a native library, `react-native*`) may be mocked, as may `src/native/`, `src/platform/` and `src/utils/deviceLocale`, but not `@react-navigation/*`. `jest.unmock` is never reported, nor `jest.requireActual` of React Navigation.

Source: [`eslint/plugin/rules/test-mocks-only-edges.js`](../../eslint/plugin/rules/test-mocks-only-edges.js) · spec: [`__tests__/lint/rules/test-mocks-only-edges.test.ts`](../../__tests__/lint/rules/test-mocks-only-edges.test.ts)
