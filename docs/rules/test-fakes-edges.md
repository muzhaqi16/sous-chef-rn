# `sous-chef/test-fakes-edges`

Outside the data layer a test fakes only the device and network: never Apollo, the replica, a row type or a fixture.

## Reports

- Outside the data layer a test checks behaviour over the in-memory replica and a fake server (`docs/development.md` § Testing), never an Apollo mock: what the person sees, what a hook returns, or what the server received.
- Outside the data layer a test seeds what the device holds through the builders (`#/test-utils/builders/*`), never the replica, Drizzle or a row type: a storage change then rewrites the builders, not the test.
- Seed through a builder in the app's terms (`#/test-utils/builders/*`), not a fixture that states a stored row or a cached answer; the builder grows the field the test needs.
- Outside the data layer the network is faked at its edge (`renderOnDevice`'s `EdgeServer`), never by mocking Apollo, `src/apollo` or an operation's document or hook.
- With `cacheAndRows`: Outside the data layer a test reaches the network through `renderOnDevice`'s `EdgeServer` and seeds the device through the builders: it never builds, seeds or reads Apollo's cache or client itself.
- With `cacheAndRows`: Seed what the device holds through the builders, not a helper that lands stored rows or queued mutations.
- With `cacheAndRows`: Assert what the person sees, what a hook returns or what `EdgeServer` received, never what Apollo's cache holds.

The bans apply to imports and to the module a `jest.mock`, `jest.requireActual` (and the other `jest` module calls) or `require` names, by where it resolves.

## Use instead

`renderOnDevice` / `renderHookOnDevice` over builders in the app's terms (`aPantry`, `anAccount`, …), with an `EdgeServer` that records what the server received and answers what a test states (`docs/development.md` § Testing).

## Why

Tests that mocked Apollo per operation and asserted its cache were 54% of the lines the SQLite move changed. A test that fakes only the device and network describes what the app does, so a storage or transport change does not rewrite it. A test that reads the replica, names a row type or seeds a fixture's stored shape is coupled the same way, one layer down. Its own rule ID rather than a `no-restricted-imports` or boundaries entry: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Options

Off unless the config sets it.

- `cacheAndRows`: also refuses what lets a test build, seed or read Apollo's cache or stored rows by hand.

  - A value import of `@apollo/client` (and its `core`, `cache`, `masking`, `local-state` and `react` entry points), `src/apollo` or the app's client (`#app/apolloClient`). A type, and the edge a test answers at (`ApolloLink`, `Observable`, `gql`, `ApolloClient`, an error class), stay allowed.
  - The helpers that land stored rows or queued mutations: `listRowSeed`, `nodeRowDatabase`, `queuedMutation`, `scopeRowSeed`.
  - `cacheShows` and `screenShows` from `cacheWaits`, which assert on the cache; `withDeadline` stays allowed.

  `apolloReactMock`, `rawCacheSeed` and `bareInMemoryCache` (`restricted-syntax.md`) point at helpers only a data-layer test may import, so where this option is set they apply to data-layer tests only.

## Exempt

Enabled for test files outside the data layer: tests under `src/replica/`, `src/apollo/`, `src/graphql/`, `src/entities/`, a feature's `offline/`, `cache/` and `graphql/`, `src/hooks/data/`, `src/hooks/apollo/`, `__tests__/apollo/`, `__tests__/graphql/` and `__tests__/helpers/` may still use Apollo's. Findings older than the rule are in `eslint-suppressions.json`.

Source: [`eslint/plugin/rules/test-fakes-edges.js`](../../eslint/plugin/rules/test-fakes-edges.js) · spec: [`__tests__/lint/rules/test-fakes-edges.test.ts`](../../__tests__/lint/rules/test-fakes-edges.test.ts)
