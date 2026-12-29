# Development

Setup, commands, build variants, and the quality gates. For contribution terms
and PR etiquette see [`CONTRIBUTING.md`](../CONTRIBUTING.md); for how the code is
organized see [`architecture.md`](architecture.md).

- [Prerequisites](#prerequisites)
- [Setup](#setup)
- [Environment files](#environment-files)
- [Running the app](#running-the-app)
- [GraphQL codegen](#graphql-codegen)
- [Testing](#testing)
- [Quality gates](#quality-gates)
- [Releases](#releases)
- [Command reference](#command-reference)
- [Troubleshooting](#troubleshooting)

---

## Prerequisites

- **Node.js**, at the version `engines` in `package.json` names
- A working React Native environment for
  [Android](https://reactnative.dev/docs/set-up-your-environment?platform=android)
  and/or [iOS](https://reactnative.dev/docs/set-up-your-environment?platform=ios)
  (iOS requires macOS with Xcode and CocoaPods)
- A running Sous Chef GraphQL API for anything beyond building. Without a
  backend you can still install, build, typecheck, lint, and run the unit tests.
- **A GitHub token that can read packages**, in `NODE_AUTH_TOKEN`, for the install.
  `@muzhaqi16/receipt-rules` (the receipt rules the API shares) comes from GitHub
  Packages, which needs a token even to read, and `.npmrc` sends it from that
  variable. With the GitHub CLI: `gh auth refresh -h github.com -s read:packages`
  once, then `NODE_AUTH_TOKEN=$(gh auth token)`. Without it, an install fails with
  `E401 ... User cannot be authenticated with the token provided` unless npm's cache
  already holds the package; nothing fails at runtime.

## Setup

```bash
git clone https://github.com/muzhaqi16/sous-chef-rn.git
cd sous-chef-rn
export NODE_AUTH_TOKEN=$(gh auth token)   # see Prerequisites
npm install            # also generates src/config/env.generated.ts
cp .env.example .env   # fill in your values
npm run codegen        # generate GraphQL types from the schema
```

`postinstall` runs `scripts/generate-env.js`, which turns your `.env` into
`src/config/env.generated.ts`. If you edit `.env`, re-run:

```bash
npm run genenv
```

The generated `RAW_ENV` is typed as the core's `Env` (`src/platform/ports.ts`),
so a key added to the generator's `KEYS` also needs its field there. The app
reads it through `env` from `#config/env`, which the mobile host fills from
this file at startup.

---

## Environment files

`.env.example` documents every variable. The essentials:

| Variable                        | Purpose                                                                |
| ------------------------------- | ---------------------------------------------------------------------- |
| `API_URL`                       | GraphQL HTTP endpoint (default local: `http://localhost:4000/graphql`) |
| `WEB_SOCKET_URL`                | GraphQL WebSocket endpoint for subscriptions                           |
| `API_KEY`                       | Backend API key                                                        |
| `NODE_ENV`                      | `development` · `staging` · `production`                               |
| `WEB_APP_URL`                   | Used for deep links and redirects                                      |
| `OTLP_METRICS_*`, `OTLP_LOGS_*` | Optional telemetry — see [`telemetry-setup.md`](telemetry-setup.md)    |

Per-variant files (`.env`, `.env.staging`, `.env.production`) are selected by
the build scripts. Never commit a file with real credentials.

---

## Running the app

```bash
npm start          # Metro bundler
npm run ios        # iOS simulator
npm run android    # Android device or emulator
```

### iOS variants

```bash
npm run ios        # SousChefRN                (uses .env)
npm run ios:stg    # SousChefRN (Staging)      (uses .env.staging)
npm run ios:prod   # SousChefRN (Production)   (uses .env.production)
```

### Android variants

Android builds go through `scripts/run-android.sh`, driven by two environment
variables:

- **`MODE`** — `debug` (default) · `staging` · `production` · `release` ·
  `localRelease`. `staging` and `production` select `.env.staging` /
  `.env.production` automatically; the rest fall through to `.env`. An `ENVFILE`
  you set yourself always wins.
- **`TARGET`** / **`DEVICE_ID`** — which device(s) to install to (see
  `scripts/android-target.sh`).

```bash
npm run android                  # MODE=debug
npm run android:stg              # MODE=staging
npm run android:prod             # MODE=production
npm run android:release          # MODE=release
npm run android:local-release    # MODE=localRelease
npm run android:all              # TARGET=all — every connected device
npm run android:emulator
npm run android:phone
```

Any combination works directly:

```bash
MODE=staging TARGET=all npm run android
MODE=release DEVICE_ID=emulator-5554 npm run android
```

The script sets up an `adb reverse tcp:4000 tcp:4000` tunnel before launching,
so a debug build reaches an API running on your machine.

**`release` and `staging` are built by CI, not locally.** They are produced by
`build-android.yml`, which writes the signing key and the env file from repository
secrets. Locally you build `debug`, `staging`/`production` (debug builds against a
deployed API), or `localRelease`.

**`localRelease` is the release-shaped local build.** Minified, Hermes bytecode,
`initWith release`, and debug-signed on purpose — which is what lets it build
with no upload key, and what earns it `ALLOW_LAUNCH_ARG_AUTH`
(`scripts/check-launch-arg-auth.mjs` enforces both halves). Use it for any
measurement or profiling run.

**Signing fails closed.** `release` and `staging` need all four of
`MYAPP_UPLOAD_STORE_FILE`, `MYAPP_UPLOAD_STORE_PASSWORD`, `MYAPP_UPLOAD_KEY_ALIAS`
and `MYAPP_UPLOAD_KEY_PASSWORD`; without them the Gradle build **fails** instead
of falling back to the committed `debug.keystore`. Since those variants only ever
build in CI, the case this guards is a CI one: a secret that is renamed, rotated
away, or missing from a newly added environment would otherwise produce a
debug-signed artifact that looks like a release and is updatable by anyone
holding the public debug key. It fails the workflow instead.

### Android device helpers

```bash
npm run adb:devices      # list connected devices
npm run adb:gql          # set up the adb reverse tunnel manually
npm run adb:gql:clear    # tear it down
npm run adb:log          # ReactNative / ReactNativeJS logcat
npm run adb:log:app      # crashes and errors only
npm run adb:kill         # restart the adb server
```

More detail: [`android-build-setup.md`](android-build-setup.md),
[`android-devices-readme.md`](android-devices-readme.md).

---

## GraphQL codegen

Run after **any** `.graphql` change and after moving `@muzhaqi16/api-schema` to another version:

```bash
npm run codegen
```

The `codegen` script in `package.json` runs these in order:

1. `codegen:schema` — writes `src/graphql/generated/schema.graphql` from the
   first of these that applies, and prints which one it took:

   - in CI (`CI` set), the installed `@muzhaqi16/api-schema`;
   - the API at the shell's `API_URL` (default `http://localhost:4000/graphql`)
     when it answers. `.env`'s `API_URL` is the app's endpoint and is not read;
   - the installed package, with a warning. Never start the API to get a live
     schema.

   The committed `schema.graphql` is what the pinned package prints: run
   `CI=1 npm run codegen` before committing it, and PR checks fail one that
   differs (`npm run codegen:schema -- --check`). A schema taken from the
   local API is for exploring and is never committed. Either way the API's
   own directives (`@auth`, `@requireFeature`), which the live API lists and
   the package leaves out, are dropped (`scripts/lib/clientSchemaPlugin.js`).

   The offline classes always come from the installed package's
   `offline-classes.json`, which the generated `OfflineClassOf` holds the writes
   to. So a mutation only the local API has is unclassed until the API publishes
   its package: `EveryMutationClassed` in `mutationDocuments.generated.ts` fails
   `npm run typecheck`, here and in CI, and installing the published package
   clears it. No such mutation has existed yet, so the exact error is unrecorded.

2. `codegen:readers` — writes `src/graphql/readers/<type>Readers.graphql`, what
   the queries read on a type, for each `...<Type>Readers` a mutation spreads.
3. `graphql-codegen` — emits `*.generated.ts` next to each operation file; one it no longer writes is deleted (`codegen.ts`'s
   `beforeAllFileWrite` hook).
4. `codegen:versioned` — writes the types whose rows carry a server `version`,
   for `answerOrderingLink`.
5. `codegen:rows` — writes the replica's tables from what each feed's pull
   documents select, and `src/replica/releasedTables/<version>.json`.

The version is pinned exactly; every version is a prerelease, so a range
matches none. A version names what was built,
`<apiVersion>-<commit7>-s<hash16>`, the same in every environment; a dist-tag
names where it runs (`dev`, `stg`, `prod`, never `latest`), and moves when a
build is promoted. The API publishes a version when a change merges to its
`dev` or `main`. A client change that needs API work production doesn't run
yet pins the API's dev build, then runs codegen from it:

```bash
npm install --save-dev --save-exact @muzhaqi16/api-schema@dev
CI=1 npm run codegen
```

Before the client ships, the pin moves to the version `prod` names; the
release check holds the release to what production serves
(`.github/actions/release-check`).

`schema.graphql` and `src/replica/releasedTables/<version>.json` are committed;
the rest of the output is gitignored. CI fails when either is stale.

```bash
npm run codegen:watch          # regenerate on change while developing
```

`npm run lint` validates every `.graphql` operation against the schema
(`fields-on-correct-type` and `no-deprecated` are both errors), which surfaces
API drift one file at a time instead of as a surprise codegen batch failure. It
reads the checked-in schema, so run `codegen` first if yours is stale.

---

## Testing

### Unit and integration

```bash
npm test                                    # full Jest suite
npm run test:changed                        # only what changed vs main
npx jest --findRelatedTests path/to/File.ts # what a specific file affects
```

A test outside the data layer runs on the device (§ On the device below): it
imports no Apollo test helper, replica, row type or fixture, and mocks no Apollo
module or operation hook (`sous-chef/test-fakes-edges`). The data layer's
own tests, and tests not yet moved, use `renderHookWithApollo` /
`renderWithApollo` from `__tests__/helpers/apolloMockProvider.tsx`. Two layers, and a description has
to say which is which, because crediting one's fidelity to the other hides a
bare cache. The NETWORK is schema-driven: an
executable schema built from the real SDL, mocked by `addMocksToSchema`. The
CACHE is the production one — `makeCache()`, so type policies, merge and read
functions and `possibleTypes` are all loaded, and a test reads through the same
rules the app does. Mocking `@apollo/client/react` directly is banned by lint
(`no-restricted-syntax`: `apolloReactMock`):
it couples tests to operation names and bypasses the very cache integration the
tests exist to catch. Helper shortcuts: `recordMock()` to capture the variables
Apollo actually observed, `seedCache()` to pre-write entities that hooks read
with `cache.readFragment`.

The default is kept by lint, not by a test: `new InMemoryCache()` in a test file
is a `no-restricted-syntax` (`bareInMemoryCache`) error. Only the two behavioural
assertions remain in `__tests__/apollo/testCacheIsTheProductionCache.test.ts`.

Shared auto-mocks live in `__mocks__/` folders next to their modules
(`Environment`, `logger`, MMKV storage, navigation hooks, token scheduler, …) —
override per-suite with `mockReturnValue` rather than replacing the module.

Every store starts each test at a fresh install: `__mocks__/zustand.ts`,
Zustand's testing mock, resets each one before every test and hydrates a
persisted one again (probe `storeReset.library.test.ts`). A test seeds a store
through a builder or `setState`.

### On the device: builders and `renderOnDevice`

A test of a component, screen or hook seeds what the device holds and checks
behaviour: what the person sees, what a hook returns, or what the server
received. Only the device and the network are fakes; the replica, the hooks
and the write path are the app's own.

- **Builders** (`__tests__/helpers/builders/`) put data on the device in the
  app's terms: `aPantry({ id, items: [aPantryItem({ name, unit: { symbol:
'cups', type: 'VOLUME' }, batches: [aPantryItemBatch({ id, expiresOn })] })]
})`. A test states only what it turns on; a builder gives every field the
  app reads a default (a batch starts active, sealed, unpriced and undated; a
  unit is named by its symbol and its id is `unit-<symbol>`) and the SDL
  completes the rest. Outside the data layer builders are the only test code
  that writes storage (`test-fakes-edges` refuses the replica and row types,
  and with `cacheAndRows` Apollo's cache and the row-seeding helpers), so a
  storage change edits them, not the tests. A field a test needs and no
  builder states is added to the builder, never seeded around it; a new
  entity adds its builder beside `pantry.ts`.
- **Reference data** (units, categories, currencies, store chains): a seed or
  an `EdgeServer` answer that names one lands its reference row too, so a test
  states a unit by its symbol and nothing more. `theReference({ chains, ... })`
  holds rows no seed names, `theUnits('g', 'kg')` units by symbol, and
  `referenceRows` gives the rows for a test that opens its own store.
- **The account**: `anAccount({ readsIn: 'IMPERIAL', pricesOn: true })` sets
  the signed-in person's settings on their row and in the mirror a session
  fills from it. A test never mocks `useReadingSystem` or a settings hook.
- **`renderOnDevice(ui, { seed, link })`** opens the in-memory replica
  (`installMemoryPlatform`, `nodeRowDatabase`), lands the seeds and renders
  under a real client. Its default link is an `EdgeServer`, which receives
  every request and answers none, so a write shows as the device made it.
- **A hook**: `renderHookOnDevice(() => useThing(id), { seed, link })` returns
  what it returns, on the same device (`useOpenPantryItemBatch.test.ts`).
- **What the person sees**: query in RNTL's order: `getByRole`, then the
  text-input queries, then `getByText`; a testID from the app's `*testIDs`
  module last. Drive it with `userEvent` (`fireEvent` only for an event it
  lacks), and assert with the specific matcher (`toBeVisible`,
  `toBeDisabled`, `toHaveStyle`; `toHaveProp` last). A test never reads the
  component tree (`UNSAFE_*`, `findAll`: `componentTreeRead`). An icon is
  decorative, so a glyph that alone carries a meaning is an accessibility gap
  in its component. A pull is `pullToRefresh(scrollView)`, RNTL 14.1's
  `user.pullToRefresh`; what a sheet was handed is `modalsPresented()`
  (`gorhomEdge.ts`), read as what the server received; a sheet's content
  renders through the installed portal, so it sees only what the app mounts
  above its host. A native stack's bar
  title is drawn by the platform, so a test tells screens apart by what they
  show, never by the navigator's state (`navigatorStateRead`).
- **What the server received**: `await server.receives(Document)` waits inside
  `act` for the request, then `server.requestsFor(Document)` gives each
  request's variables.
- **What the server answers**: `new EdgeServer().answers(Document, data)`
  answers that operation, typed by its document and completed from the SDL:
  a payload of `null` is a write the server queued, a `ValidationError` one a
  refusal. `fails(Document, aRefusal('FORBIDDEN'))` refuses it top-level, its
  code typed by the schema's. Pass another fake's link (a `ListServer`'s) when
  the test needs a server that keeps state.
- **A fake API over the SDL**, one that keeps state and answers writes, is
  built only when a converted feature's sending is under test and neither
  `EdgeServer` nor `ListServer` can serve it.
- **Real navigation** (a home tab the resync leaves until shown): the file
  calls `jest.unmock('@react-navigation/native')`, mocks
  `react-native-safe-area-context` with the library's own
  `react-native-safe-area-context/jest/mock` (react-navigation's
  `SafeAreaProviderCompat` calls `use()`, which takes only a real context),
  wraps `HomeTabs` in `TabBarActionsProvider` for its tab bar, and binds the
  app's `navigationRef`. A tab asks once its navigator has committed, so its
  first request is awaited with `server.requested` outside `act`
  (`__tests__/harness/resyncOnScreen.test.tsx`).
- **A session that refreshes**: `refreshes: true` runs the app's own token
  refresh where `jest.setup.js` mocks it, over the app's links, and the
  session holds `DEVICE_REFRESH_TOKEN`; the server answers `RefreshTokenDocument`
  (`__tests__/harness/tokenRefreshOnDevice.test.tsx`).

### Apollo testing patterns

These are for data-layer tests (`src/apollo/`, `src/replica/`, `src/graphql/`,
`src/entities/`, a feature's `offline/`, `cache/` and `graphql/`,
`src/hooks/{data,apollo}/`, `__tests__/{apollo,graphql,helpers}/`). Outside
them `test-fakes-edges` refuses `apolloMockProvider`, so a test seeds and
renders on the device as above. The rules are summarized in
`.claude/rules/testing.md`; this is the full pattern set.

```ts
// ✅ Correct — production cache + schema-driven network mocks, type-safe
//
// Import `MockedResponse` from the helper, NOT from '@apollo/client/testing'
// (the flat import there is deprecated; the helper re-exports the canonical
// MockLink.MockedResponse type).
import {
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';

const operationMocks: MockedResponse[] = [
  {
    request: { query: GetItemDoc, variables: { id: '1' } },
    result: { data: { item: { __typename: 'Item', id: '1', name: 'A' } } },
  },
];

const { result } = renderHookWithApollo(() => useItem('1'), { operationMocks });
```

```ts
// ❌ Anti-pattern — couples to operation names, no cache, refactor-broken
jest.mock('@apollo/client/react', () => ({
  useQuery: jest.fn((doc) => {
    if (doc?.definitions?.[0]?.name?.value === 'GetItem') return { data: ... };
  }),
}));
```

The helper supports two modes:

- **`operationMocks: MockedResponse[]`** — explicit per-operation
  request/response pairs (preferred for assertions on exact data flow)
- **`mocks` + `resolvers`** — schema-driven auto-mocks via
  `@graphql-tools/mock` (preferred for setup-heavy tests where exact shapes
  don't matter)

For mutation tests: assert on the cache after the mutation, not on the mock
function. The whole point is exercising the cache update path the production
code relies on.

**Gotchas:**

1. **A failing mutation RESOLVES; it does not throw.** Both production
   (`src/apollo/client.ts`) and the shared `apolloMockProvider` set
   `mutate: { errorPolicy: 'all' }`, so a GraphQL or network failure arrives
   as `{ data: undefined, error }`. A `catch` around a mutation therefore only
   sees a link-level throw (e.g. `authLink` cancelling during logout).

   Drive a failure with an operation mock that carries an `error` and assert
   the hook's real behaviour:

   ```ts
   const failing = recordMock(SomeDocument, {
     error: new Error('network down'),
   });
   renderHookWithApollo(() => useThing(), { operationMocks: [failing.mock] });
   ```

   Do NOT stub a helper to fake the throw — that tests a path the app barely
   takes, and a hook that keys success off "the call returned" reports a failed
   write as a success. **Put the failure handling where the failure arrives: on
   the resolved result**, not only in the `catch`.

2. **Use `variables: () => true` for complex transformed inputs.** When a
   mutation's `input` is built from a non-trivial transform (a recipe form →
   CreateRecipeInput, device-info → register payload), don't mirror the
   transform in the test — use Apollo's `VariableMatcher` shape:
   `{ request: { query, variables: () => true }, result: { data: ... } }`.

3. **A query settles when its answer is awaited, never polled.** Join a read
   in flight with `client.query` inside `act`; a bare
   `await Promise.resolve()` doesn't flush Apollo's microtask chain.

4. **Schema-driven `mocks` for deep selections.** Queries with 3-4 levels of
   fragment spreads (`MealPlanFigures`, etc.) are impractical to mock literally —
   use `{ mocks: { Query: () => ({ mealPlan: { id: 'mp1' } }) } }` and let
   `@graphql-tools/mock` fill the rest.

5. **The mock provider doesn't auto-flatten connections.** If a query selects
   `pantriesConnection` but the hook reads `home.pantries` (a flat array via a
   normalizer), the test must either (a) reshape inside the test's mock
   `normalize*` helper, or (b) update the production hook to read the
   connection edges directly.

6. **A fixture's `__typename` or error code is a literal its type checks.**
   Type the fixture by its document (`AnswerOf<typeof Doc>`,
   `MockDataFor<typeof Doc>`, `QueryDataFor<typeof Doc>`): nothing checks an
   untyped one, and the helpers accept a name the schema lacks. An answer
   completed from the SDL states `__typename` only to choose a union or
   interface member; one handed to a bare `MockLink` states it on every entity,
   or Apollo can't normalize it.

**Helper shortcuts (`#/test-utils/apolloMockProvider`):**

- **`recordMock(query, { data, error?, held?, maxUsageCount? })`** — the
  variables spy. Returns `{ mock, fired, release }`: `mock` goes
  into `operationMocks`; `fired` is an array of every variables payload Apollo
  observed for that operation, in order. Assert via
  `expect(fired).toContainEqual({ … })`.
- **An in-flight assertion holds the answer, never delays it.** `held: true`
  records the request at once and answers only after `release()`, so what
  stands while it is in flight is asserted however slow the runner; a delay
  only makes the window likely, and a loaded CI runner closes it. A hand-built
  mock (top-level `errors`) is held with `holdMock(mock)`; a test that builds
  its own client takes `testMockLink(responses)`.
- **A wait ends on what it waits for** (`fixedSleep`). What the person sees
  after async work is found with `findBy*`, Testing Library's async query;
  `waitFor` holds an assertion no query reaches. What was sent is awaited with
  `requested` or `receives`; a hook's result or an absence follows its answer:
  `answered(Doc, n)` from `EdgeServer` or `operationLog()`
  (`__tests__/helpers/operationLog.ts`, passed in `links`), a read in flight
  joined with `client.query`, or the handler's own promise inside `act`.
  `EdgeServer` answers a request through promises, so these hold on either
  clock, and RNTL's 5 s timeout (`__tests__/setup/globals.js`) outlasts a
  loaded worker. On the fake clock two deliveries wait for a step, a press or a
  `findBy*` poll: Apollo hands a cache change to what shows on a 0 ms timer
  (@apollo/client 4.3.11), and `EdgeServer`'s socket opens, closes and pushes
  through `queueMicrotask`, which Jest fakes too.
- **A delay the code sets runs on the fake clock** (a debounce, a countdown, a
  backoff): `jest.useFakeTimers()`, then
  `await act(() => jest.advanceTimersByTimeAsync(DEBOUNCE_MS))` with the code's
  own constant, asserting what stands before the step first
  ([Using Fake Timers](https://testing-library.com/docs/using-fake-timers/)).
  `userEvent` advances that clock itself. `runAllTimers` only finishes an
  animation: it passes whatever comes before the end, and a timer that re-arms
  never ends.
- **A read's first answer is not always its last.** Two reads of one entity
  (`me`, a stack and its batches) race: when one writes the entity while the
  other is in flight, Apollo sends the other again once it answers, and a
  failure in between never shows. A state that follows a read awaits
  `settled(Doc)`, all its requests answered. A test of a failed read answers
  the sibling after it: MockLink's answers wait 20 to 50 ms at random, so
  their order is not the order sent.
- **`act` holds the updates made while it is awaited.** A timer's update
  renders when its step's `act` ends, so a timer that update sets (a search's
  own debounce after a field's pause) is stepped in a second `act`, and the
  request it sends is awaited with `requested` after that `act`, never in it.
- **An absence is shown by a signal.** A row with no `button` role offers no
  tap; a request that would have gone is in `fired` once a later answer has
  come; a held answer keeps a window open until `release()`.
- **`seedCache(entries)`** — pre-writes entities into a fresh PRODUCTION cache
  (`makeCache()`, not a bare `InMemoryCache`) so hooks that call
  `useApolloClient().cache.readFragment(…)` find them, and find them through the
  same policies the app reads with. Each
  entry needs `__typename` + `id` and any fields the hook reads. Pass the
  returned cache as `{ cache }` to `renderHookWithApollo`.
  A nested collection of identified entities is stored as its own records and
  referenced, so a later write to a child reaches every reader of the parent.
  **Prefer the fragment form** — `seedCache([{ fragment: SomeDoc, data }])` —
  which writes a REAL selection, completed from the SDL; the derived form
  selects only the fixture's own keys, so a reader of any other field misses.
- **`seedQuery(cache, …)` / `seedFragment(cache, …)`** — `cache.writeQuery` and
  `writeFragment`, with `data` completed from the real SDL as a mock's is, so a
  seed states only what the test asserts on and a field a query gains breaks no
  test. A stated key stands even where the SDL lacks it, and a type the SDL does
  not know is written as stated. A raw write in a data-layer test is an
  error (`rawCacheSeed`); outside the data layer a test seeds through the
  builders.
- **Pick ONE mocking strategy.** `operationMocks` and `mocks`/`resolvers` are
  mutually exclusive by type, because combined, the second is discarded in
  silence and a suite runs its hook on defaults with every test passing.
  `operationMocks: []` means "no per-operation mocks", not "answer everything
  from the schema".
- **A per-operation mock's `data` is COMPLETED from the real SDL** before it is
  served, so state only what you assert on. A field written as `undefined` is
  served ABSENT, and a field the operation does not select is an error — a
  fixture the schema cannot produce is a test of a system that does not exist.
- **A row stated in two answers is one row.** What a fixture leaves unstated
  under a stated id is named by its place in that row, so a list and a read by
  id agree on the plan's author, as a server's answers do. `MockLink` delays each
  answer by a random 20–49 ms, so a test of the order two answers land in holds
  one with `held: true` rather than relying on the order they were sent.
- **`partial: true` on a `recordMock`** is the only opt-out from schema
  completion, and it excuses exactly the `(type, field)` pairs that mock's
  payload omits. Use it only when the omission IS the subject.

### The `Environment` auto-mock

`Environment` (`src/utils/environment.ts`) is auto-mocked globally for every
test via `jest.setup.js` + `src/utils/__mocks__/environment.ts`: a complete
`jest.fn()` surface with sensible defaults (dev mode, analytics off, loggers
as no-op spies).

```ts
// ✅ Override per-suite via mockReturnValue — do not replace the whole module
import { Environment } from '#utils/environment';
beforeEach(() => {
  (Environment.isDevelopment as jest.Mock).mockReturnValue(false);
  (Environment.getApiConfig as jest.Mock).mockReturnValue({
    baseUrl: 'https://test.example.com/graphql',
  });
});
```

```ts
// ✅ For the rare suite that tests the real Environment class itself
jest.unmock('#utils/environment');
import { Environment } from '../environment';
```

```ts
// ❌ Don't — a partial factory defeats the shared mock and reintroduces
//    per-test "missing method" fragility:
jest.mock('#utils/environment', () => ({
  Environment: { isDevelopment: jest.fn() }, // missing all other methods
}));
```

The same pattern applies to `logger` (no-op `jest.fn()` per method) — assert
on `logger.error` etc. directly without redefining the mock.

A default matches what the REAL function returns under Jest.
`allowsLaunchArgAuth` defaults to `true` because the real one returns `__DEV__ ||
ALLOW_LAUNCH_ARG_AUTH`, and `__DEV__` is true under Jest — a double that inverts
the thing it stands in for silently disables coverage everywhere.

### Testing a react-hook-form form

A form cannot be stubbed with a plain object: fields render through
`Controller control={control}`, and `control` has no plain-object equivalent.
Delegate to the real hook (`jest.requireActual(...)`, seeded via
`initialState`) and spy on the writes; the test then exercises the real yup
schema, so a case expecting a refusal gets one for the real reason.
`jest.clearAllMocks()` does NOT reset a spy's implementation — a
`mockImplementation` in one test leaks its seeded form into every test after it,
so pair it with `jest.restoreAllMocks()`.

### End-to-end (Detox)

```bash
npm run test:e2e:build          # build the iOS sim app
npm run test:e2e                # run against iOS simulator

npm run test:e2e:build:android  # build for Android emulator
npm run test:e2e:android

npm run test:e2e:build:android:device
npm run test:e2e:android:device
```

If the framework cache misbehaves: `npm run test:e2e:rebuild` or
`npm run test:e2e:clean`.

---

## Quality gates

Run all three before opening a PR — CI runs the same:

```bash
npm run typecheck   # tsc for the app, test and e2e projects
npm run lint        # ESLint, including .graphql schema validation
npm test
```

`npm run lint:fix` and `npm run format` auto-fix what they can.

CI splits `npm test` across runners that start together (`pr-checks.yml`):
Jest's `mobile` project in shards (`--shard`, one per entry of the job's
matrix), and its `whole-tree` (`__tests__/architecture`, `__tests__/lint`) and
`core-portability` projects in a job of their own. A last job merges their
coverage (`scripts/merge-coverage.mjs`) into what one run would count and holds
it to `jest.config.js`'s threshold. Locally, `npm test` runs every project at
once.

Every whole-tree gate runs somewhere: the cheap ones in `pre-commit`, the
expensive ones in `pre-push` (§ Git hooks), and all of them again in
`pr-checks.yml`. These run in CI only: `codegen:schema -- --check`, the released
tables' check, `find-stale-cache-fields --check`, `check-bundled-secrets
--self-test` (`pr-checks.yml`), `check-build-provenance` (the build workflows) and
`release-check` (a store build).

`check-compiler-bailouts` (pre-push) guards a file COUNT; separately, WHICH
function bails in the files where a variant call was deliberately extracted into
a leaf — moving it back into the composite keeps the count unchanged and would
otherwise pass; and separately again, the `'use no memo'` opt-out list.
`scripts/check-compiler-bailouts.baseline.json` does not exist, and a missing
baseline makes each of the three an INVARIANT (`baselineFile` in
`scripts/lib/tooling.mjs`): no file may bail, and none may opt out.

**Why `check:version-sync` is a pre-commit hook and not a habit:** it compares
`package.json`, `versionName`, and **each** `MARKETING_VERSION` in the
pbxproj. A mismatched platform would ship reporting a version it is not:
`getVersion()` is native, so `clientVersion()` reaches the server's
minimum-version gate wrong — with nothing else failing to warn you. iOS `CURRENT_PROJECT_VERSION` and Android
`versionCode` are deliberately NOT compared: they are per-platform build
counters on independent sequences, read by `getBuildNumber()`.

### The boundary ratchets

The whole-tree gates, and where each runs:

| Gate                          | Holds                                                                                                                                                                                               | Runs in               |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `check-i18n`                  | `en`, `es`, `it`, `sq` carry the same keys, core and feature locales merged                                                                                                                         | pre-commit, CI        |
| `check-version-sync`          | `package.json`, `versionName` and every `MARKETING_VERSION` agree                                                                                                                                   | pre-commit, CI        |
| `check-startup-origin`        | the startup clock is the first module Metro's output evaluates                                                                                                                                      | pre-commit, CI        |
| `check-launch-arg-auth`       | no distributable build accepts an injected session                                                                                                                                                  | pre-commit, CI, build |
| `check-compiler-bailouts`     | no component silently skips React Compiler compilation                                                                                                                                              | pre-push, CI          |
| `check:dead-modules` (knip)   | every `src/` module and export has a production importer; a test import or `jest.mock()` does not count, an export used only in its own file is fine, and a test seam is tagged `@internal`         | pre-push, CI          |
| `check:import-cycles` (madge) | no load-time import cycle; `import type` and `await import()` edges are skipped                                                                                                                     | pre-push, CI          |
| `codegen:schema -- --check`   | the committed `schema.graphql` is what the pinned `@muzhaqi16/api-schema` prints                                                                                                                    | CI                    |
| `releasedTables/`             | each version records the tables it ships, and a file a store tag holds is unchanged                                                                                                                 | CI                    |
| `find-stale-cache-fields`     | every mutation returns what the queries read on each entity it returns (via the generated `<Type>Readers`); the readers files are current; API-blocked pairs expire when the schema gains the field | CI                    |
| `check-bundled-secrets`       | every credential in a built bundle carries a recorded decision                                                                                                                                      | build, CI self-test   |
| `check-build-provenance`      | the build identity in `env.generated.ts` is the one CI intended                                                                                                                                     | build                 |
| `release-check`               | a release's operations validate against every schema production serves, and the app compiles against each                                                                                           | store build           |

The data-layer boundary, the canonical mechanisms and the token, typography
and tier rules are lint entries in `eslint/` (`no-restricted-imports`,
`import/no-restricted-paths`, and the `sous-chef/*` rules `docs/rules/`
catalogues), or review rules in `.claude/rules/`.

### The layer gates

The core/mobile split (`docs/architecture.md` § Layers) is held by:

| Gate                                               | Holds                                                                                                                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `boundaries/dependencies` (`eslint/boundaries.js`) | a core file (a path `tsconfig.core.json` includes) imports no file outside the core, type imports included, and only the packages in `CORE_EXTERNALS`; `__tests__/lint/layerPolicies.test.ts` pins this |
| `tsconfig.core.json` (`npm run typecheck`)         | every core file compiles with no host's ambient types, at React Native's language level plus the DOM's                                                                                                  |
| `core-portability` (Jest project)                  | every core file loads in node with React Native unloadable, and core flows run there with no device: sign-out, the meal-plan writes                                                                     |
| `scripts/lib/sourceRoots.js`                       | one list of production and operation roots, read by codegen, the release check's operation list, readers, GraphQL lint, the bailout check and the GraphQL scanner tests                                 |

`core-portability` runs inside `npm test`; the others run with `npm run lint`
and `npm test`.

### Bans promoted out of the ratchet

A concern with one canonical mechanism is a `no-restricted-imports` entry in
`eslint/restrictedImports.js`, whose message names what to use instead. The
files exempt from each are the overrides `ALLOWED_DROPS` lists in
`__tests__/lint/restrictedImportsAreNotDropped.test.ts`.

### Dependency vulnerabilities

`npm audit --omit=dev --audit-level=high` (`npm run check:audit`) reports a
high or critical advisory in a PRODUCTION dependency on every PR without
failing it (`continue-on-error`): the advisory shows as a failed step inside a
passing job. Nothing is allowlisted. `dependency-audit.yml` runs the same
command weekly, opening or updating one `security`-labelled issue.

Dependabot proposes upgrades; it fails nothing, and its
`open-pull-requests-limit: 0` on the actions ecosystem stops version-update PRs
only. Detection does not depend on either.

### Pinned dependencies

An exact version names its reason and the test or condition that lifts it
here; every other dependency takes a `^` range, and the lockfile holds what is
installed. An upgrade PR runs the lifting test.

- **`react`, `react-test-renderer` and the `@react-native/*` presets.** React
  Native's template pins them to its release; they move with `react-native`
  in one upgrade, and `toolchainFollowsReactNative.test.ts` holds the ESLint
  preset to its minor.
- **The React Navigation 8 alphas** (`core`, `native`, `elements`,
  `bottom-tabs`, `native-stack`, `devtools`). An alpha can break the next, and
  the packages require each other's alphas, so they move together through an
  upgrade that runs the navigation tests.
- **`@muzhaqi16/api-schema`.** Every version is a prerelease naming one API
  build (§ GraphQL codegen).
- **`@muzhaqi16/receipt-rules`.** A new version is pinned only after
  `scripts/receipt-rules/hermes-check.mjs` passes (`docs/architecture.md`
  § Data ingestion seams).
- **`lint-staged` 17.5.1.** From 17.6, a commit that names no path stages
  every tracked file that changes while the tasks run. In this shared checkout
  that sweeps another session's edit into the commit, through the shared index
  or a private one (`GIT_INDEX_FILE`); a commit naming its paths stays clean
  from 17.6.2. The pin lifts when
  `__tests__/scripts/lintStagedCommitsWhatWasStaged.library.test.ts` passes on
  the newer version.
- **`react-native-pager-view` 10.0.2.** `react-native-tab-view` 4.3 types
  `TabView`'s props as pager-view's minus a fixed list plus its own `lazy`,
  `lazyPreloadDistance` and `renderLazyPlaceholder`; 10.0.3 adds props of those
  names with other types, so a `TabView` passing `renderLazyPlaceholder` stops
  typechecking. The one left (`ShoppingListTabs`) passes only `lazy`, so the pin
  lifts when `npm run typecheck` passes on 10.0.3.
- **`drizzle-orm` 0.45.x.** `rowDb` is a session built on Drizzle's
  `sqlite-core` driver classes, which 1.0 reworks (PowerSync's driver pins
  below 1.0 for the same reason), and keeps its own copy of the row mapper
  Drizzle marks internal. Lifts when `src/replica/__tests__/rowDb.library.test.ts`
  passes on the newer version.
- **`prettier` 2.8.8.** React Native's app template
  (`react-native-community/template`) pins it, and `@react-native/eslint-config`
  accepts any Prettier from 2 on. Prettier 3 reformats about 300 tracked files.
  Lifts when the template moves, as one commit that only reformats.

### Git hooks (installed by husky on `npm install`)

| Hook           | Runs                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **pre-commit** | `lint-staged --no-revert` — ESLint + Prettier on staged files, then each one's own tests (`__tests__/<name>*.test.ts(x)` beside it), each finished test file shown as it ends (`__tests__/setup/commitProgress.js`); a failed task never resets the shared tree — then the whole-tree checks that cost ~0.2s together: `check-i18n`, `check-version-sync`, `check-startup-origin`, `check-launch-arg-auth` |
| **commit-msg** | commitlint — [Conventional Commits](https://www.conventionalcommits.org/) required                                                                                                                                                                                                                                                                                                                         |
| **pre-push**   | `typecheck`, `check:compiler-bailouts`, `check:dead-modules` (knip) and `check:import-cycles` (madge) **concurrently**                                                                                                                                                                                                                                                                                     |

The split is by cost. A commit runs the tests named for its files; a test that
only imports one runs in CI, which runs the whole suite on every push to a
branch with a pull request into `main`, draft or not. The four sub-second
checks run per commit so a broken locale key or a version drift surfaces at the
commit that caused it. The four expensive ones are independent, so pre-push
runs them at the same time, each into its own log so the output does not
interleave.

**A tag-only push skips the code gates entirely.** Git names every ref being
pushed on the hook's stdin; when they are all `refs/tags/*` there are no new
commits to check, and the gates would only be judging the working tree.
`npm run tag:*` pushes twice — delete, then create — so without the skip it
would run the whole suite twice for an operation that ships no code.

### Agent configuration

`.claude/` tracks its `rules/`, `hooks/` and `settings.json`; the rest stays
local. `settings.json` holds:

- **Hooks.** After an edit, `lint-edited-file.sh` lints the file and records a
  TypeScript one for the Stop hook. At Stop, `typecheck-on-stop.sh` runs
  `npm run typecheck` when the session edited TypeScript.
  `block-hook-bypass.sh` refuses a command that skips the git hooks.
- **The ask list**: the edits `CLAUDE.md` § How rules are held names.
- **The plugin switch.** `enabledPlugins` turns `mattpocock-skills` off here. A
  switch names a plugin, so it never reaches a skill installed at user level
  (`~/.claude/skills/`): several of that plugin's skills are installed there
  on purpose, and stay. Where one disagrees with `CLAUDE.md` or an area rule,
  the repo's rule holds.

### i18n

```bash
npm run i18n:check
```

`en`, `es`, `it`, and `sq` must stay structurally identical. This also runs on
pre-commit.

---

## Releases

Tags drive the release pipelines:

```bash
npm run tag:dev
npm run tag:stg
npm run tag:prod
npm run tag:android:prod   # Android only
npm run tag:ios            # iOS only
```

Play builds need no tag: every merge to `main` reaches the internal track, and
**Promote Android** releases one to production.

`npm run codegen` writes the tables this version ships to
`src/replica/releasedTables/<version>.json`, which later builds must carry a
phone's rows from ([`data-tiers.md`](data-tiers.md) § Rows only the phone
holds): run it in the version-bump commit too. Every merge to `main` builds the
store apps, so a version `main` holds keeps its file as it is there (CI compares
them), and a later change to those tables starts with the next version.

Pipelines, environments, and secrets: [`CI_CD.md`](CI_CD.md) and
[`github-actions-environments.md`](github-actions-environments.md).

---

## Command reference

<details>
<summary><strong>All npm scripts</strong></summary>

**Run**

| Command                                                 | Description                |
| ------------------------------------------------------- | -------------------------- |
| `start`                                                 | Metro bundler              |
| `reset:cache`                                           | Metro with a cleared cache |
| `ios` / `ios:stg` / `ios:prod`                          | iOS simulator, per scheme  |
| `android` + `MODE`/`TARGET`                             | Android build + install    |
| `android:stg` / `:prod` / `:release` / `:local-release` | Android variant shortcuts  |
| `android:all` / `:emulator` / `:phone`                  | Target shortcuts           |

**Codegen**

| Command          | Description                                          |
| ---------------- | ---------------------------------------------------- |
| `codegen`        | Every step of § GraphQL codegen                      |
| `codegen:schema` | Schema pull only                                     |
| `codegen:watch`  | Regenerate on change                                 |
| `genenv`         | Regenerate `src/config/env.generated.ts` from `.env` |

**Quality**

| Command                 | Description                                                 |
| ----------------------- | ----------------------------------------------------------- |
| `typecheck`             | `tsc --noEmit` for app and tests                            |
| `lint` / `lint:fix`     | ESLint (cached)                                             |
| `format`                | Prettier                                                    |
| `i18n:check`            | Locale parity                                               |
| `check:dead-modules`    | knip: a `src/` module or export with no production importer |
| `check:import-cycles`   | madge: load-time import cycles                              |
| `check:audit`           | `npm audit` over production dependencies                    |
| `test` / `test:changed` | Jest                                                        |
| `test:e2e*`             | Detox                                                       |

**Performance measurement**

| Command                                     | Description                                                                                                                                                                                     |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `perf` / `perf:baseline` / `perf:stability` | Reassure render-time benchmarks                                                                                                                                                                 |
| `perf:ios:baseline`                         | n `simctl` cold launches, one metric set each, read back from Mimir into `e2e/artifacts/ios-baseline.json`. Drives the app directly rather than through Detox, which inflates the pre-JS window |
| `perf:ios:frames`                           | Samples the simulator screen from launch and classifies frames by PNG size to time first real content. iOS has no OS-side fully-drawn marker, so this is the only cross-check available there   |

Both iOS tools need a release build installed and signed in, tutorials
dismissed, and the local API plus OTLP collector up. Numbers from an iOS
simulator OVERSTATE (it runs arm64 natively on the Mac's cores), so compare
iOS to iOS, build over build — never against an Android device figure.

**Build & analysis**

| Command                         | Description                                |
| ------------------------------- | ------------------------------------------ |
| `android:build`                 | Release APK                                |
| `android:build:bundle`          | Release AAB                                |
| `android:clean`                 | `gradlew clean`                            |
| `ios:clean`                     | Clear `ios/build` and re-run `pod install` |
| `build:prune`                   | Prune native build output; runs pre-build  |
| `bundle:ios` / `bundle:android` | Produce a production JS bundle + sourcemap |
| `bundle:analyze`                | `source-map-explorer` over the bundle      |

**Reference snapshot**

`node scripts/generate-reference-snapshot.mjs [--url <graphql url>]` writes
`src/features/catalog/offline/shippedReferenceRows.json`: the units, categories,
currencies and store chains a phone with no account starts from, as the API's
`REFERENCE` scope holds them. The scope is read signed in, with
`SOUS_CHEF_TOKEN` in the environment, or `SOUS_CHEF_EMAIL` and
`SOUS_CHEF_PASSWORD`, whose session ends with the run. Every request carries the
app's API key: `SOUS_CHEF_API_KEY`, else `API_KEY` from `.env.production`. None
of them is printed or written.

**Housekeeping**

| Command     | Description                           |
| ----------- | ------------------------------------- |
| `npm:clean` | Nuke `node_modules` and the npm cache |
| `watchman`  | Reset watchman                        |
| `adb:*`     | Android device helpers                |
| `tag:*`     | Create release tags                   |

</details>

---

## Troubleshooting

**Metro serving stale code** — `npm run reset:cache`, and `npm run watchman` if
file watching itself is confused.

**Android clean build**

```bash
npm run android:clean
npx react-native clean
rm -rf android/app/build android/app/.cxx
```

**iOS clean build** — `npm run ios:clean` (clears `ios/build`, re-runs
`pod install`).

**Disk full mid-build** (`No space left on device`, often inside `pod install`)
— Xcode and Gradle never delete native build output; it reached 34 GB in one
checkout. Every build script runs `build:prune` first: it deletes derived data
unused for 14 days or written by an older Xcode, and Android native output (app
and `node_modules/*/android`) with no Gradle build for 14 days. Below 15 GB free
it also deletes all Android output, then iOS output oldest first, keeping the
newest; if that is not enough it stops the build. A running `xcodebuild` or
Gradle build keeps its platform's output. It warns about a simulator holding an
older app version, and never erases one: that wipes its logins. `--android` or
`--ios` limits a run, and `npm run build:prune -- --max-age-days 0` removes all
of it.

**Android autofill offers nothing on a screen** — the screen's views report
that they are not laid out, so no autofill session starts
(react-native-screens#3130, open), and nothing typed there is offered for saving. Diagnose with
`adb shell cmd autofill set log_level verbose` and
`adb logcat | grep -E "AutofillSession|not laid out|no node"`, then set the log
level back to `off`.

**ProGuard/R8 issues in release builds** —
[`android-proguard-debugging.md`](android-proguard-debugging.md).

**Frame drops or slow lists** —
[`performance-monitoring.md`](performance-monitoring.md) and
[`flashlist-performance-analysis.md`](flashlist-performance-analysis.md). The
in-app Performance Dashboard (admin accounts) shows live FPS, startup timings,
and the slowest components and screen transitions.
