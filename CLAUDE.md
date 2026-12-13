# Sous Chef RN — project instructions

React Native 0.88 (New Architecture) · React 19.3 + React Compiler · Apollo
Client 4.3 (`dataMasking` on) + GraphQL codegen · Unistyles 3 · FlashList v2 ·
React Navigation 8 · Zustand · i18next · MMKV. Offline-first: writes land on
the device's rows immediately and replay through an offline queue.

## How rules are held

- **Lint and tests carry most rules, and report them where you break them.**
  Every `.ts`, `.tsx`, `.js`, `.mjs` or `.graphql` file an agent edits is linted
  once the edit lands, and the findings come back to the agent (a hook in the
  untracked `.claude/`, so this checkout only); at commit, lint-staged
  (`lint-staged.config.js`) lints every staged file `npm run lint` covers and
  runs the tests related to staged app TypeScript; `typecheck` runs before each
  push and in CI. `docs/rules/README.md` indexes every
  `sous-chef/*` rule and `docs/rules/restricted-syntax.md` every
  `no-restricted-syntax` entry, each message naming the replacement. This file
  holds what NO gate catches, and names the enforcer where one exists.
- **Loosening a gate is the user's decision.** Edits to `eslint/`,
  `eslint.config.js`, the three tsconfigs, `knip.json`, `.madgerc`,
  `commitlint.config.js`, `lint-staged.config.js`, `.husky/`, workflows and
  `.claude/` settings and hooks are `ask`-gated; a command that skips git hooks
  (`--no-verify`, `commit -n` or `am -n`, `HUSKY=0`,
  `core.hooksPath`) is refused. A disable comment is an error; a justified exemption is a file-scoped
  override in `eslint/project.js`. Never allowlist a finding — fix it: no
  bulk-suppressions file (`noBulkSuppressions.test.ts`), so a new rule lands
  with its findings fixed.
- **A rule resting on a library's behaviour names its probe** (`Probe:`): a test
  that runs the installed package, so an upgrade that changes the behaviour fails
  CI. What only a device shows is stated at the code it shapes. An exact
  version names its reason and the test that lifts it (`docs/development.md`
  § Pinned dependencies); every other dependency takes a `^` range.
- **A new rule is configuration of a tool already installed**: a type, a
  boundaries policy, a core or installed plugin's ESLint rule
  (`no-restricted-imports`, `no-restricted-syntax`), a TypeScript compiler
  option, or the tool's own config. What none of them can express is held by
  review and written here. A new rule is never a custom lint rule, a test that
  reads the source, or a check script; a test checks behaviour, the app's or an
  installed library's (a probe) — `docs/rules/README.md` § Which gate.

## Commands

```bash
npm start / npm run ios / npm run android    # dev loop
npm run codegen      # schema (local API; else, and in CI, @muzhaqi16/api-schema) + types; after any .graphql change
npm run typecheck    # app (tests included), core AND e2e tsconfigs
npm run lint         # ESLint incl. every .graphql vs the checked-in schema; --max-warnings 0
npm test             # full suite, unfiltered (~1,260 test files)

# after a change, before pushing
npm run typecheck && npm run lint && npm test
npm run check:compiler-bailouts
npm run check:dead-modules && npm run check:import-cycles
```

Every other whole-tree gate and which hook or workflow runs it:
`docs/development.md` § Quality gates and § Git hooks.

## Working agreements

- **Parallel sessions share this checkout** — touch only your task's files; no
  `stash`, `reset --hard`, `checkout .`.
- **The API repo (`sous-chef-api`) is read-only**: read it to verify a contract,
  align the client to it, never edit it.
- **After every codegen, diff `src/graphql/generated/schema.graphql`** and commit
  it with the change it came with, whichever source codegen took (it prints
  which; pre-push fails while the committed one differs). Never start the API for it. Its doc
  comments record BEHAVIOUR changes, so a doc-only diff can be a contract
  change; the package's `offline-classes.json` and the API's
  `docs/api/client-*.md` record the rest.
- Conventional Commits (commitlint); PR guidance in `CONTRIBUTING.md`.
- **Measurement decides what to change.** Numbers from a release build, acted on
  from a device (an emulator and an iOS simulator both run faster than a
  phone), with a control run first. The full protocol: `docs/performance-monitoring.md`
  § Measurement protocol.

## Architecture: the dependency rule

Storage and the API are details behind the app's own types, so swapping one
stays inside the data layer; UI libraries are used directly. Storage is behind
it today; feature hooks still call Apollo, which `view-model-imports` allows.
This axis sits beside core and mobile. New code follows it; old code moves when
a change touches it. Folder roles, the
end state and when its larger pieces start: `docs/architecture.md`
§ Dependency rule.

- **Dependencies point toward the domain**: presentation → hooks → domain ←
  data layer, where presentation may also read an entity data module's read
  hooks and a hook its feature's `offline/`. The data layer is `offline/`,
  `cache/`, `graphql/`, all of `src/entities/<entity>/` but its `domain/`,
  generated files, `src/hooks/data/`, `src/hooks/apollo/`, `src/replica/` and
  `src/apollo/`. Every `src/` file has exactly one role
  (`eslint/dependencyRoles.js`, `dependencyRoles.test.ts`).
- **Presentation** (the components and screens in `screens/`, `components/`,
  `ui/`, `context/` and `src/components/`) imports domain types, its feature's
  hooks, an entity data module's read hooks, other features' public API and
  the kit, never `#replica`,
  `drizzle-orm`, `@apollo/client`, `#apollo`, `#app/apolloClient`, `#graphql` or a
  `*.generated` file
  (`sous-chef/presentation-imports`). Support code
  (`src/{utils,types,constants,context,navigation,config,i18n,styles,theme}/`,
  a feature's `utils/` and `types.ts`) is held to the same bans
  (`sous-chef/support-imports`).
- **A hook is a view model** (`hooks/`, or a `use*.ts` beside its component): it
  reads through an entity's data module (`src/entities/<entity>/<entity>Data.ts`,
  or its feature's `offline/`), never the replica, Drizzle or a row type
  (`sous-chef/view-model-imports`), and returns the app's values. A kit hook
  beside a component runs no transport (`@apollo/client`, `src/apollo`).
- **A type the UI reads is the app's**, written in a feature's or entity's
  `domain/` (`src/domain/` when 2+ features share it) under the app's name,
  matching the API's only where the two coincide. Generated GraphQL and row
  types stay in the data layer, which maps them: no component's props and
  nothing a hook, data module, store or service exports carries one, inferred
  or not, by any export form or a `Pick`/`Omit` copy
  (`sous-chef/exposes-no-generated-type`).
- **A business rule is a pure function in `domain/`**, which imports no
  framework, storage or transport library, only the pure ones the rule lists
  (`sous-chef/domain-imports`).
- **A write takes ids and values**; the data layer reads `version` when it sends
  (`sous-chef/no-version-outside-data`).
- **Tests check behaviour**: what the person sees, what a hook returns, or what
  the server received; outside the data layer, never Apollo's client or cache,
  `MockLink`, a row-seeding helper or a transport-shaped fixture
  (`sous-chef/test-fakes-edges`), and never a mock of a feature, entity or hook
  module (`sous-chef/test-mocks-only-edges`): the network edge is `EdgeServer`,
  which records what was sent and answers an online read from the SDL.
- **A shared mechanism changes on one feature first**, and its contract is fixed
  before the rest move.

## Structure & boundaries

Map and reasoning: `docs/architecture.md`.

- `src/features/<name>/` holds all fourteen features, auth and onboarding included;
  `src/screens/` holds only `SplashScreen` and `NotFoundScreen`. Feature shape:
  `manifest.ts` (`id` = dir name), `screens/` (+ `registration.ts`, except
  `today`, whose stack imports its screen), `hooks/`, `components/`, colocated
  `.graphql`.
- **The registry split is load-bearing.** Navigation iterates `registry.ts`;
  launch-path code reads `registry.static.ts` (i18n, push routes) and
  `registry.cache.ts` (type policies); the write kernel reads `registry.data.ts`
  and the feed engine `registry.feed.ts`. Shell wiring goes in
  `manifest.static.ts`, never an import of `registry.ts` — § Five registries.
  Its gates hold it (`staticFeatureRegistry.test.ts`, `launchPathWeight.test.ts`,
  the layer policies, `check:import-cycles`), not a measured launch time.
- **Feature API boundary** (`boundaries/dependencies`; `BOUNDARY_ELEMENTS` in
  `eslint/boundaries.js` is the one statement): a feature's `context/`,
  `utils/`, `components/`, `cache/` and `hooks/mutations/` are internal; its
  `offline/` and `graphql/` are internal to other features, though shared code
  may import them; everything else — `screens/`, top-level `hooks/`, `ui/`, `testIDs.ts`,
  `*Fragments.generated.ts` types — is importable. `catalog/` owns the grocery `Item`,
  pickers and storage locations; its `ui/` is the shared grocery-item UI. Tests are exempt.
- **Kit** (`src/hooks/`, `src/components/`): only what 2+ features use, no
  `#features/*` import, no `.graphql`. `src/components/` has four tiers (atoms,
  molecules, organisms, templates), placed by what a component RENDERS
  (`atoms/README.md`), beside `providers/` and `performance/`. Review holds "no domain-named kit file" and "no kernel
  module named after a feature" (navigation stacks exempt).
- `src/entities/<entity>/` is an entity 2+ features write (its cache writers,
  write descriptors and the documents they write to); it imports no feature.
- `src/domain/` is logic 2+ features share and imports no feature, a type
  included; `src/app/` is the composition root;
  `src/bootstrap/` (core) is what every host runs to start the core.
- **Two layers, by folder** (`scripts/lib/layers.js`): **core** runs without
  React Native and loads with nothing installed; **mobile** is the React Native
  app; the web host's plan is `docs/web-host-decision.md`. Core imports only core and `CORE_EXTERNALS` (`boundaries/dependencies`),
  and the `core-portability` Jest project loads every core file in node. A file
  that mixes layers moves; the map grows no exception. In a feature, a hook that
  renders, picks an icon or reaches a device sits beside its UI, and a shape
  both sides read goes in its `types.ts`.
- **Core reaches the device only through a port** (`requirePlatform`,
  `src/platform/`), read where it is used and never while a module loads
  (`coreLoadsWithNothingInstalled.test.ts`, `installEvaluatesEagerly.test.ts`,
  `platformInstallOrder.test.ts`); persisted stores hydrate when the host
  starts them (`startPersistedStores`). A host registers its presenters,
  its session steps (`registerSessionHost`) and its start-up steps (`StartupHost`).
- **One list of source roots** (`scripts/lib/sourceRoots.js`): codegen, the
  manifest, readers, GraphQL lint and the scanner tests read it, so a new
  scanner takes its roots from there. `src` is also written into `knip.json`,
  the madge command, the lint-staged globs, `eslint/dependencyRoles.js` and
  `scripts/lib/layers.js`, so a host's root is added there too.
- **A capability a fork or build may switch off is a `FeatureFlag`**
  (`src/config/featureFlags.ts`), read only through `useFeatureFlag`; with it off
  its feature works as before, so it plugs in through an optional prop or a
  selector hook, never a branch inside existing code — `docs/architecture.md`.
- **Aliases** are added ONLY in `tsconfig.json` `paths`. Each top-level `src/`
  folder is `#<name>`; irregular: `#operations`, `#generated`,
  `#/test-utils/*` → `__tests__/helpers/*`.
- **A `src/` module or export needs a PRODUCTION importer** (`check:dead-modules`):
  a test or `jest.mock()` does not count, so dead code goes with its test; a
  deliberate test seam is tagged `@internal`. knip checks files and value
  exports only: an unused exported type, or an export used only in its own
  file, is not reported.
- **Every member a hook returns is read by production code**
  (`hookMembersAreConsumed.test.ts`). An unread one is a gap to wire or code to
  delete, never an allowlist entry.

## State ownership

- **Server owns it → the replica's rows for a scope it holds, Apollo for the
  rest; else Zustand** via `#store/useAppStore`'s named hooks, never a
  whole-store subscription; Zustand and a store itself (`useAppStore`, a
  feature's `use…Store`) are imported only in the store folders
  (`sous-chef/store-access`). A context only for what a subtree
  passes down.
- **A feature store calls `registerSessionScopedStore(name, reset)`**
  (`sessionEndLeavesNoData.test.ts`), and persists through `persistStore`
  (`#store/persistedStores`) under a `SessionScopedPersistedKey` or a
  `KeptPersistedKey` (its `name` type; the `zustand/middleware` `persist`
  import ban and `no-restricted-syntax` `rawPersist`).
- **Notifications are the account's rows** (`NOTIFICATION_TABLE`): the badge is
  a count over them (`unreadNotificationCount`), `null` until the account's
  feed is read whole, so neither the bell nor the OS badge shows a 0 it never
  read; a write moves the row and the count follows (`badgeSync.test.ts`).

## TypeScript & comments

- **Transport and storage types come from codegen**, never hand-written; the
  app's domain types are written in `domain/` (§ Architecture).
- **A condition the types say cannot matter is an error** (`no-unnecessary-condition`,
  all production `src/`). **Never delete a runtime guard to satisfy it**: delete a
  dead branch, or widen the type where DECLARED — annotate the receiving variable
  with a non-union type such as `{ data?: T }` (a union annotation, like a
  destructured binding, is narrowed back by the assignment), or `switch` +
  `default` over a closed enum. `docs/architecture.md` § Type-level gates.
- **`noUncheckedIndexedAccess` is on**: bind and guard
  (`const [first] = xs; if (!first) return;`); `!` only in tests. A lookup table
  is keyed by its real key type (`sous-chef/no-string-keyed-lookup`).
- **A comment says only what code cannot** — a library gotcha, an invariant an
  edit would silently break. Present tense; one to three lines, no run over six;
  under half the code in a 60+ line file; no `@param` echoing the signature.
  Rationale goes in the PR or `docs/`, history in git — `docs/architecture.md`
  § Comments.

## GraphQL & Apollo

Deep dive: `docs/apollo-client-patterns.md`; offline model:
`docs/local-first-architecture.md`.

- **Apollo is the transport and the cache for online-only data, never the
  offline database** (`docs/data-tiers-decision.md`): what a person changes
  offline is the local replica's rows. Shopping lists, pantries, homes, meal
  plans, templates, the account (profile, settings, notifications, saves,
  dismissals), the recipes it wrote or saved and the stores it or its homes own
  are rows; a recipe or store outside them is read online. No local write
  touches Apollo's cache: a row write is sent `no-cache` and lands through its
  mutator (`rowWritesRouting.test.ts`).
- **One copy per held instance**: a document Apollo caches selects a replica
  type's key and what the server computes beside it, never a column of a row
  the device holds (`cacheTierSelectsNoRowFields.test.ts`; a partly held type
  at its `reach.roots`). A reader of an online answer resolves the held row
  first by id and the answer fills the rest (`rowFirst`,
  `recipeReadsAreRowFirst.test.ts`).

- **What renders gets data from a data hook**, as plain values and callbacks: its
  feature's `hooks/`, or a `use*.ts` beside the UI that owns a display query
  (`COLOCATED_DATA_HOOKS`). **A write is a core hook's**: no mobile-layer module
  imports `useMutation` (the mobile-layer `useMutation` policy in
  `LAYER_POLICIES`, `eslint/boundaries.js`); a host's device
  services write about the device through the client. The `src/apollo` import
  zone and `sous-chef/hook-returns-no-library-type` hold part of the rest; a
  screen or component importing `useQuery` or the client fails
  `sous-chef/presentation-imports`, and review catches only a client reached
  through some other module. `useFragment` and masking types belong in hooks; a component takes
  the app's values.
- **The data layer reads a held row whole or not at all**: `useRow` / `useRows`
  / `heldRow` (`src/replica/useRow.ts`), or Drizzle through `rowDb`, inside the
  entity's data module, which hands the UI the app's type.
- **Fragments are for what Apollo caches** and live with the hook that owns the
  online read, which returns the app's values; a component owns no fragment. The
  hook's fragment is named `<Consumer>_<entity>`, and a query spreads the
  fragments of the hooks it feeds. A core document spreads only core fragments
  (`documentOwnership.test.ts`), and a fragment read by id is selected whole by
  a query (`fragmentsReadByIdAreFetched.test.ts`).
- **Never `readFragment` while rendering**: a masked result keeps its identity
  when only masked fields change, so the read freezes. `useFragment`
  (`from: x ?? null`), or `useFragmentList` for a list (`renderTimeReadFragment`).
  Probe: `maskedResultIdentity.library.test.ts`.
- **A mutation returns what the queries read** (`find-stale-cache-fields`,
  strict): it spreads the generated `...<Type>Readers` (`src/graphql/readers/`,
  `npm run codegen:readers`) on each entity it returns, plus its hook's own
  fragment. A removal returns only the key; connections stay with their edge
  writers.
- **A response that states a count settles it**: no handler adjusts on top. The
  replica's scopes count from their rows.
- **A local-first write is one `defineRowWrite`** beside it (a feature's
  `offline/localWrites.ts`; the account's in `sharedWrites.ts`): its queue
  settings, the rows it changes and its replay hooks, listed in that feature's
  `*_ROW_WRITES`; the kernel derives its tables from them. It is sent through
  `useLocalWrite(binding, settle)` (its core `sendLocalWrite` outside a hook),
  which checks the inputs against the write. A row mutator's `apply` runs again
  over every newer server copy, so it is deterministic
  (`sous-chef/local-write-is-deterministic`). **`commit` lands what the answer
  does NOT state**, so read the mutation's selection first; no gate catches a
  `commit` that misses one — `docs/local-first-architecture.md` § 2.
- **Every mutation declares what it does offline** (`docs/data-tiers-decision.md`
  § What works offline): a local write, or `defineOnlineWrite(Document, { needs })`
  in its feature's `offline/onlineWrites.ts`, which `queueLink` refuses while the
  API is unavailable and never queues (`everyWriteDeclaresItsOfflineClass.test.ts`).
  The API's classes (`@offlineSafe`, `@offlineReview`, `@onlineOnly` on the
  server), shipped in the installed `@muzhaqi16/api-schema` as
  `offline-classes.json` (`SAFE`, `REVIEW`, `ONLINE_ONLY`), say what a client may queue: a write may be
  stricter, never looser (`defineRowWrite` takes only a document answering a
  generated `QueueableMutationField`, and `mutationDocuments.generated.ts` fails
  typecheck while the API leaves a mutation unclassed).
- **A row write's answer states each row it lands whole** (every column of its
  table) or names it by its key; a partly held type is whole at its
  `reach.roots`. A short answer leaves a created row's columns empty once it
  settles (`optimisticEntityCompleteness.test.ts`).
- **A refusal keeps the change** (`QueueStatus.REFUSED`, the Changes not saved list):
  a write declaring `conflict` settles a `VERSION_CONFLICT` from the row
  (`conflictOutcome`), and `recoverable: false` is only for a flow with its own
  retry — `docs/local-first-architecture.md` § Offline queue.
- **A local-first create builds its row as its table's type**: what it knows,
  else what Apollo's cache holds whole of an online entity it names
  (`cachedRecord`), else its table's default (`<TABLE>_DEFAULTS`, generated by
  `generate-row-tables.mjs`). A shared `*Fragments.graphql` has a consumer-list
  header, 2+ operations and 1+ hook. A cell over Apollo-cached data is
  **strict** (`null` on `!complete`), a panel **resilient** with guarded scalar
  reads; offline, a detail of a recipe the device does not hold falls back to a
  complete smaller fragment read by entity, never to a partial read.
- **A selection that spreads a fragment on a type with an `id` selects `id`
  directly** — masking hides the spread's `id`, so `cache.identify` warns and
  returns `undefined` and `useFragment` answers `{}` marked complete
  (`sous-chef/selects-key-field-directly`). Probe:
  `maskedResultIdentity.library.test.ts`.
- **`Unmasked<>` only where Apollo's signature carries it**: data a cache writer
  round-trips through `readFragment`/`writeFragment`. Never a prop, state or
  render-facing return; never `@unmask`.
- **`errorPolicy: 'all'` is this app's default** (`src/apollo/defaultOptions.ts`;
  Apollo's own is `'none'`): **a failed mutation RESOLVES** —
  `{ data: undefined, error }` on a network error, the server's `data` (null or
  partial) beside `error` on a GraphQL error — so handle failure on the result,
  not only in a `catch`.
- **Settle a write with `settleMutation`** (`applied | queued | failed`; queued
  is never a failure) and narrow with `appliedPayload(data)`
  (`no-restricted-syntax` `useMutationOnError` and `unwrapPayload`).
- **`localFirst` goes on the `useMutation` options**, which `useLocalWrite` sets; a
  per-call context object replaces the hook's, so extra keys use the callback form
  (`sous-chef/queueable-write-is-local-first`).
- **Pick a mutation pattern from `docs/apollo-client-patterns.md` § Choosing a pattern** (no `update` callback by
  default, `refetchQueries` last). No write passes an `optimisticResponse`: a
  local-first one shows on its rows (`sous-chef/queueable-write-is-local-first`,
  `optimisticResponseCast`).
- **A field whose rules live in a merge policy is written with
  `cache.writeFragment`**, never `cache.modify`, which skips the merge.
  Probe: `cacheModifyFieldAddition.library.test.ts`.
- **Suspense hooks are not adopted** (`docs/apollo-client-patterns.md`
  § Apollo Client 4.x Notes).
- **Gate a screen on `loading && !data`, NEVER `loading`** — under
  `cache-and-network` (this app's watch default) or `network-only` it is true
  on every mount, warm cache or not; only a complete `cache-first` read starts
  at `false`. A defaults-filling hook returns a flag
  (`hasLoadedSettings`); the loading branch stays inside the header wrapper.
- **A query that must not run yet takes `skipToken`**, never `skip:` with
  placeholder variables. `skipToken` keeps the last run's data, so a hook whose
  subject can change while skipped checks `result.variables` first. Probe:
  `useShoppingListItemsQuery.test.ts`.
- **`returnPartialData: false`: an INCOMPLETE read hands over no data**, so every
  writer writes the full shape its reader selects. `!data` can also mean an
  error with no earlier data, a `skipToken` query before its first run, or a
  `network-only` read in flight. Probes: `loadingOnMount.library.test.ts`,
  `partialAfterFailedRead.library.test.ts`.
- **A read in flight never undoes a local-first write**: its copy of a held row
  lands as the server's, under the pending writes, which apply again over it,
  so no hook refetches for this (`src/replica/__tests__/rowWrites.test.ts`).
- **A field `merge` identifies a row by its reference** (`readEdgeNodeId`,
  `fieldPolicyReadsRowId`): a row selecting its parent is not stored yet when the
  parent's merge runs. Probe: `normalizedRowMergeProbe.test.ts`.
- **Every network read of a versioned row selects `version`** (`sous-chef/network-read-selects-version`;
  a removal's key is no read),
  and an answer's older copy never replaces a newer row (`answerOrderingLink`). Never invent or
  default a version: a write sends it as the lock. Probe: `normalizedRowMergeProbe.test.ts`.
- **Offline has one meaning**: `useIsApiUnavailable` (`isApiUnavailable` outside
  React), the decision the read path acts on. Raw `isOnline` is transport's: it
  reads as online through an API outage on working Wi-Fi
  (`no-restricted-syntax` `rawConnectivity`).
- **A miss offline is never an answer**: data the device does not hold is
  `useDataState`'s `offline`, never "none", "not found" or empty days, and a
  search with no held match says so through `useNoMatchCopy`. No gate holds this;
  each screen classifies its own read.
- **Resync is `RefetchEventManager`** (`src/apollo/refetchEvents.ts`): app
  foreground, API reachable, socket reconnect, a language change, leaving a
  household and a screen shown, each waiting for the offline queue to drain
  (`queueManager.whenIdle()`) before it refetches. Never add
  a refetch listener; a search, preview or analytics query sets `refetchOn: false`
  (`no-restricted-syntax` `transientQueryResync`), and a lazy query re-issued to refresh
  sets `nextFetchPolicy: 'network-only'`. Probe:
  `lazyReexecuteFetchPolicy.test.tsx`.
- **A subscription is `useRecoveringSubscription`**, which pairs `useSubscription`
  with `useSubscriptionTransportRecovery` (a one-door policy in
  `eslint/boundaries.js` keeps `useSubscription` to it); **a WebSocket close is
  judged by code** (`src/apollo/links/wsCloseCodes.ts`), never reason.

## Session end & token rotation

Mechanism: `docs/session-and-transport.md`. Only the bullets naming a test have
a gate.

- **`authService.logout()` is the only sign-out a person starts**; a session the
  server ends runs `runSessionEnd`. `SESSION_SCOPED_STATE` lists the root
  store's fields a session end removes, a feature store empties through
  `registerSessionScopedStore`, and the teardown steps remove the Apollo cache,
  the queue and the tokens (`sessionEndLeavesNoData.test.ts`).
- **Never `client.stop()`**: one client serves every session, and `stop()` ends
  its watched queries and disconnects resync for good; `clearStore` cancels what
  is in flight (`sessionEndKeepsResync.test.ts`).
- **A session end STOPS things before clearing**: `runSessionTeardown()` first,
  the sign-out gate is one counted `whileSessionEnds` scope held through the
  store reset, `queueManager.onLogout()` only on deliberate sign-out, `/health`
  keeps probing.
- **A session end mints nothing**: `setTokens` refuses a pair inside the scope,
  and a refresh that outlives its session is discarded (`refreshToken.ts`) —
  `/revoke` retires the whole token family, its successor included.
- **Push delivery follows the session**: every session end revokes its refresh
  token (`POST /revoke`, parked in the keychain until the API answers), never
  the push token. `login`/`register` await `ensureDeviceId()` or the session is
  bound to no device.
- **A session end DROPS the socket client** (`disposeWebSocket()`), not just
  disposes it; no second reconnect loop; reconnect pacing goes in `url()`.
- **`AUTH_REFRESH_TOKEN_SUPERSEDED` ≠ `_INVALID`** — never sign out on the first;
  retry only once a different token is stored (`retryWithSuccessorToken`).
- **Only ONE transport presents the refresh token** (`registerRefreshInFlightCheck`);
  **never send on a dead access token** — await `proactiveTokenRefresh()`.
- **`getDeviceId()` is sync and never mints; `ensureDeviceId()` is the async
  single-flight resolver** (`singleDeviceIdentity.test.ts`).
- **Setting a password uses `newPasswordRule`; signing in uses `passwordRule`**,
  each mirroring the server (`auth.test.ts`).

## UI layer

Mechanism, evidence and traps for everything below: `docs/ui-layer.md`.

### One mechanism per concern

Each concern is solved once; an import ban or `sous-chef/*` rule names the
replacement when you reach past it — a growing list (`FlashList`), an image
(`CachedImage`), a modal (`useStandardBottomSheet` / `alertService`), a bar's
menu (an action's `menu`, the platform's through `ActionMenu`), a date or
quantity (`src/utils` formatters), money (`useMoney`, at its currency's
`decimalPlaces`), device storage (a Zustand slice), loading
(`Loading`), a toast (`toastService`), navigation (`useAppNavigation`), text
(`<Text role>` + `tone`), inputs (`ThemedTextInput`), icons (`<Icon tone>`),
colour and spacing (`theme.*`), elevation (`theme.shadows`), text on a fill (its
`on*` token), local search (`useLocalSearch`), and nothing for reduce motion or
memoization. A screen is `Screen` or a preset over it (`SubScreen` for a pushed
screen, `FormScreen`, `DetailTemplate`, …) and never assembles its own header,
back control, gutter or safe area (`no-restricted-syntax`
`screenRendersNoScaffold`, `handRolledSafeArea`, `plainBackOnScreen`,
`pageGutterRead` and `gutterOffWithoutList`; the Header and BackButton zones in
`BOUNDARY_ZONES`; `headerGeometry.test.tsx`). No gate holds these:

- **A sheet is `Sheet`; a centred dialog is `Dialog`; a full-screen form is
  `FormScreen`.**
- **A list row is a `RowCard` + `rowSurface` + `rowContent`**: its own card
  (the primitives carry no gap, radius or shadow — `rowPrimitiveDrawsCard`,
  `rowCardDrawsNoCard` hold those two), the `theme.layout.row*` steps,
  `rowType` for its text, `StatusLine` for its status, and its photo or
  nothing (no placeholder or stand-in icon).
- **A control that switches what a screen shows is `ModeTabs`**, with the
  view's actions in `trailing`; a choice inside a form is a `SegmentedControl`.
- **Radius and z-index are `theme.*` tokens; a duration, spring or curve is
  `theme.motion`.**
- **A shared actions bag is `createActionsContext`**; a value read while
  rendering is `createValueContext`.
- **A form is react-hook-form + a yup schema beside it**; a write's outcome is
  `settleMutation`.

### Screens, sheets, rows

- **`Screen` never applies the top inset** — the navigator does. A bare
  `<SafeAreaView>` (no `edges`) insets all four sides.
- **A screen's header is the platform's bar**: every native stack spreads
  `stackScreenOptions`, which hides it, and a scaffold that draws a `standard`
  header turns it on for its route (`ScreenHeader` → `NativeHeader`), so no
  route sets `headerShown`. Over a photo it lies clear (`background`).
- **A sheet's shell is `Sheet`** (`view | form | list`), its bar in gorhom's
  handle slot; `view` and `form` scroll their content, a form sized to it.
  A sheet whose scrollable fills it is `list` (`sheetScrollableIsBounded.test.ts`).
- **A `Dialog` stays mounted and is driven by `visible`**, so on iOS its
  content stays live through the fade-out and `onDismiss` fires (RN's `Modal`
  fades out either way). Content goes in `DialogBody`, actions in
  `DialogFooter`.
- **Spacing: no component carries an outer margin; the parent's `gap` spaces
  blocks** — `pageTop` under every header (`Screen` `leadIn`), `sectionGap`
  between a page's sections, `stackGap` within a form, sheet or section;
  rows outside a list sit in `RowGroup`; a touch target is pulled so space is
  measured to what is drawn; controls fixed above a list are `ListWithControls`,
  whose gap to the rows does not scroll (`componentRootsCarryNoOuterMargin.test.ts`,
  `rowsOutsideListsAreGrouped.test.ts`, `no-restricted-syntax` `listUnderControlsTakesLeadIn`;
  `docs/ui-layer.md` § Spacing).
- **A row thumbnail carries no margin** (`rowContent`'s `gap` spaces it). **A
  skeleton row uses the same primitives; its container adds NO gap**, and owns
  the gutter only when it is a standalone sibling list.

### Unistyles

- **`StyleSheet.create(theme => …)`** styles RN primitives; runtime flags go
  through `const variantStyles = styles.useVariants(…)`, read from what it returns
  (`sous-chef/use-variants-return-is-read`); a per-element value is a dynamic
  function style. Merge a caller style as `style={[styles.x, callerStyle]}`. An element that can't take a
  typography `role` spreads `...theme.type.<role>`. Switches use `BaseSwitch`.
- **`withUnistyles(Component)`** themes a third-party component's props. A wrapper
  2+ files use lives in `src/components/atoms/themedComponents.tsx`; a single-use
  one stays beside its user.
- **Never wrap a `Pressable`, RN's or RNGH's, with `withUnistyles`**: it
  replaces a function-style `style` with `{}`, by design upstream. RN's needs no
  wrapper.
- **A node reanimated animates takes no themed Unistyles style**
  (`sous-chef/animated-node-takes-no-themed-style`): on Unistyles 3.5 the React
  commit after a theme change put the old values back at and under a Reanimated
  view. Themed values go in a theme-only `useAnimatedStyle` over
  `useAnimatedTheme()`, or on a non-animated parent. A Reanimated container
  with a scroll-driven style and themed descendants renders
  `<ThemeEpochSentinel />` (`CollapsingHeroDetail`). Unistyles 3.6–3.9 fixed
  this upstream (#1315, #1353, #1393); both rules stay until a device check on
  the installed 3.9.1 shows the revert gone.
- **`useUnistyles()` only for runtime metadata** (`rt.*`); a `theme.*` read
  re-renders on every theme change. The cross-library exceptions are listed in
  `docs/ui-layer.md`.
- **Unistyles runs through `withUnistylesConfig`, outermost in `metro.config.js`**,
  with no Babel plugin (having both throws). A StyleSheet records what it reads
  at runtime, and RN components are swapped inside `node_modules` too; a raw one
  is imported from `react-native/index.js`. A config change needs `--reset-cache`.

### Theme: elevation, colour, motion

- **The shadow ramp is PER THEME**; `src/theme/foundations/shadows.ts` is the only
  place a `boxShadow` geometry is written, except a shadow whose colour is the point.
- **The motion scale stops at 300 ms**; a loop's longer period stays a literal.
- **Never branch an animation on reduce motion** — Reanimated applies it.
  `useMotionEnabled()` is the ONE read, for what a zero duration can't stop. Probe: `reanimatedReduceMotion.library.test.ts`.
- **State moving one node is a Reanimated CSS transition; a self-running loop is a CSS
  animation**, both gated by `useMotionEnabled()` (CSS ignores reduce motion). Shared
  values are for gestures, scroll, live values and orchestrated motion — `docs/reanimated.md`.

### Gestures & scroll hosts

- **The default `Pressable` comes from `#components/atoms/themedComponents`.** Inside a
  `Swipeable`, a `GestureDetector` chain or `RectButton`-style coordination, use
  RNGH's. Use RNGH's `ScrollView` only when RNGH gestures sit inside it.
- **A FlashList whose rows carry RNGH gestures renders
  `renderScrollComponent={SwipeAwareScrollComponent}`**: RNGH's refresh control needs
  it, and RNGH's own takeover cancellation is measured on one list only. A list with
  no RNGH rows may be exempted in `eslint/project.js`
  (`sous-chef/flashlist-declares-scroll-component`). Probe: `rnghNestedScroll.library.test.ts`.
- **Pull-to-refresh matches its host** (`sous-chef/rngh-refresh-control-matches-host`):
  an RNGH host takes an explicit `refreshControl={<ThemedRefreshControl … />}`
  (a bare `onRefresh` builds RN's control, which drops RNGH's gesture); a plain
  RN host takes `PlainScrollRefreshControl`; a standalone RNGH scroller renders
  `SwipeAwareScrollComponent`, never a hand-rolled RNGH `<ScrollView>`, or the
  Android spinner parks. Probe: `withUnistylesPropPassthrough.library.test.ts`.
- **`SwipeAwareScrollComponent`'s `nestedScrollEnabled={false}` stays** until a
  real-finger A/B measures it. Probe: `rnghNestedScroll.library.test.ts`.

### Bottom sheets

- **Drive a sheet with `visible` + `onDismiss`**; never inline `BottomSheet`,
  which conflicts with the global backdrop.
- **A sheet opens fresh**: its form state lives in its content, which gorhom
  unmounts on dismiss, so no `prevVisible` reset; what a sheet deliberately
  keeps lives in its parent.
- **Every text input inside a sheet resolves to gorhom's `BottomSheetTextInput`**:
  a text input is only ever `ThemedTextInput`, which asks gorhom where it renders
  (`useInBottomSheet`); gorhom's throws outside a sheet.
- **A form sheet names no stops** (`SheetProps` in
  `src/components/templates/Sheet.tsx`): a `Sheet` without
  `snapPoints` sizes to its content, and gorhom's `interactive` lift raises it
  above the keyboard; its scroll view is plain, never keyboard-aware, which would
  scroll for the keyboard while gorhom moves the sheet. A sheet set to `extend`
  has one stop. Never hardcode `bottomOffset` or pass it `undefined` (it
  defaults to `theme.spacing.md`); it is the gap kept between the keyboard and
  the caret (the input's bottom edge until a selection arrives).
- **A scrollable in a sheet sits in a `View style={{ flex: 1 }}`, never in
  `BottomSheetView`**, which is absolute with no height
  (`sous-chef/no-scrollable-in-bottom-sheet-view`).

### Lists (FlashList v2)

- **A vertical FlashList is `flex: 1` (a flex basis of 0), so its host gives
  it a height**
  (`sous-chef/recycling-list-host-is-bounded`). No `estimatedItemSize` workalike.
- **Never feed FlashList `data` from `useDeferredValue` or inside
  `startTransition`**: production fatal `not enough layouts` —
  `docs/flashlist-layout-index-race.md`.
- **A list using `useFlashListPerformance` passes `perfCallbacks.CellRendererComponent`
  AND `onCommitLayoutEffect`** (`no-restricted-syntax` `flashListHalfWired`); the renderer is always set, and only its cell
  registry is sampled per session (an unsampled session gets
  `PlainAnimatedCellRenderer`) — `docs/flashlist-performance-analysis.md`.
- **A skeleton over a mounting FlashList releases on `hasContentLayout`**, never
  on loading flags or `onLoad`; its cover exists from the list's FIRST commit,
  and a settled EMPTY list releases on `rowCount: 0`.
- **`InteractionManager` is gone from React Native** (reading it throws in development); use `requestIdleCallback`.

### Pickers, row actions, forms

- **Autocomplete hooks use `useAutocompleteSearch`** (`src/features/catalog/hooks/`):
  `localFirst: true` only for a complete reference set; offline, a network picker
  answers from its `fallbackItems` by itself, and staleness is handled centrally.
  `InlineAutocomplete` caps at 6,
  else a modal picker; a stacked picker sets `stackBehavior="push"`.
- **Wrap vertically stacked form content in `DropdownStack`**; never hand-roll
  zIndex chains — the failure is device-only.
- **A swipeable row takes `leftActions` / `rightActions` of `SwipeAction`
  descriptors**; `key` is also the accessibility action name. Edit and delete
  builders live in `SwipeableItem/commonActions.ts`; `removesRow` is read by the
  row renderer.
- **`DynamicFormFields` renders a `component` NAME through the registry** that
  `FieldRendererProvider` supplies in `App.tsx`; callbacks travel in `props`; an
  entry rendering its own message sets `ownsErrorDisplay`.
- **A field the user can fix is reported ON the field**; alerts are for
  submission failures.
- **Validation is a yup schema beside the form** via `yupResolver`, `Controller`
  and `handleSubmit(onValid, reportValidationErrors)`; the submit hook does not
  validate. Messages resolve LAZILY (`key => () => t(key)`,
  `src/utils/validation/common.ts`).
- **A cross-field rule needs an explicit `trigger()`**, or `rules={{ deps }}` where
  a `Controller` owns the write; a field a rule reads lives IN the form
  (`validationMessagesAreRendered.test.ts`). A paged form maps field → page
  (`FIELD_PAGE`) and navigates before reporting.
- **`dirtyFields` omits clean fields**: read it for truthiness, assert `toBeUndefined()`.
- **An editable quantity is seeded by `formatQuantityForInput`**: a cooking
  fraction only where it equals the value to three places, else the number
  rounded to three, in the device's decimal separator (`notation: 'decimal'` when
  the keypad has no `/`). Display rounds to at most three decimals (1/8 is 0.125).
  **`quantityInput` is re-formatted, never shown verbatim** — the API echoes a
  sent number as a float string, typed text trimmed, and a summed total in
  kitchen fractions.

### Navigation

- **Navigators default to `inactiveBehavior: 'pause'`; only `HomeTabs` and the
  root `Home` screen set `'none'`** (a `satisfies` in `HomeTabs.tsx` and
  `RootNavigator.tsx`; `no-restricted-syntax` `inactiveBehaviorOutsideHome`).
- **Under `'none'`, a secondary consumer of another tab's query stands its watcher
  down while blurred**: `skip: !isFocused` via `useFocusEffect`, plus
  `fetchPolicy: 'cache-first'` (load-bearing), plus `usePreservedConnection`.
  No hook needs this today.

## React Compiler & worklets

- **No `useMemo`/`useCallback`/`React.memo`** until a profile shows a re-render
  on unchanged props, or an effect depends on the value and must not re-fire
  (react.dev's escape hatch), noted in a comment. Hook returns and inline `renderItem`s
  are already memoized; a dependency-array reference is a module-scope function
  (`checkPantryBelongsToHome`, `useDefaultHome.ts`). Memoization skips re-renders,
  never a mount: a slow `(mount)` needs fewer elements.
- **`check-compiler-bailouts` holds production `src` to zero bailouts and zero
  `'use no memo'`.**
- **A `finally` (or catch-less `try`), or a value block (`?.` `??` `&&` `||`
  ternary) inside a `try` body, bails the whole function** — move the conditional
  after the `try`; `src/utils/finallyHelpers.ts` for `finally`. Probe: `compilerTryShapes.library.test.ts`.
- **Never read or write `ref.current` during render**, except to initialise it
  once (`if (ref.current === null) ref.current = …`); otherwise adjust state
  during render.
- **A `scheduleOnRN` callback is defined in RN scope**, as the library requires,
  and takes at most one extra argument (`scheduleOnRNTooManyArguments`, a
  project choice: the library serialises objects, arrays, Map, Set and
  functions too) — `docs/rules/restricted-syntax.md`.

## i18n

Mechanism: `docs/i18n-architecture.md`. Lint holds the module-level `t`, `t`
defaults, prose literals, rendered enums, number–noun concatenation, and server
`message` text reaching the screen.

- **A feature owns its copy** (`src/features/<name>/locales/`, registered via
  `manifest.static.ts` and `src/i18n/localeTypes.ts` —
  `featureLocaleRegistration.test.ts`); `src/i18n/locales/` is shared copy, whose
  `errors.*`, `empty.*`, `labels.*` are the one home (`canonicalVocabulary.test.ts`).
- **The product name is `{{appName}}`** (`appNameInterpolation.test.ts`).
- **Keys are typed** (`TranslationKey`, `KeyUnder<'prefix'>`; `isTranslationKey`
  for server data). Never cast a string to a key.
- **Plural categories are derived** (`completePluralCategories`); a missing one
  falls to `fallbackLng` in the installed i18next 26 (from 27.1 the same
  language's `_other` comes first). Probe: `pluralCategories.test.ts`.
- **Never inflect for the reader's gender** (`addresseeGender.test.ts`); an
  interpolated `{{resource}}`/`{{entity}}` takes a frame nothing agrees with
  (`entityLabelAgreement.test.ts`).
- No guard proves completeness: prose under a name none of them reads passes all of them.

## Testing

Patterns: `docs/development.md` § Testing.

- **Assert what the person sees, what a hook returns, or what the server
  received**; a cache or store is asserted only in its own data-layer tests.
  Drive a failure with a mock carrying `error`, never a stubbed throw.
- **A test outside the data layer runs on the device**: it seeds through the
  builders and renders with `renderOnDevice` (`__tests__/helpers/builders/`,
  `docs/development.md` § On the device); the Apollo test helpers stay with
  the data layer's tests (`sous-chef/test-fakes-edges`).
- A mock's `data` is completed from the SDL: state only what you assert on;
  `partial: true` opts out. `operationMocks: []` is not "answer from the schema".
  A cache seed is too, through `seedQuery` / `seedFragment` (`rawCacheSeed`),
  in the data layer's tests only.
- **`Environment` and `Telemetry` are mocked for every test** (their
  `__mocks__`, applied in `jest.setup.js`): override with `mockReturnValue`,
  never a partial `jest.mock` factory.
- Never stub a react-hook-form form with an object: use the real hook. Undo a
  spy's `mockImplementation` with `jest.restoreAllMocks()`, which restores only
  `jest.spyOn` spies; a `jest.fn()` needs `mockReset`.

## Bundled credentials

Classify every credential-shaped `KEYS` var `PUBLIC_BY_DESIGN` (never an
infrastructure credential) or `ACCEPTED_FINDINGS` (`check-bundled-secrets.mjs`).
Launch-argument auth is gated on the signed artifact (`check-launch-arg-auth.mjs`).
`docs/bundled-credentials-decision.md`.

## Documentation

`docs/README.md` indexes every doc. Most used: `docs/architecture.md` ·
`docs/apollo-client-patterns.md` · `docs/local-first-architecture.md` ·
`docs/session-and-transport.md` · `docs/ui-layer.md` ·
`docs/development.md` ·
`docs/i18n-architecture.md` · `docs/rules/README.md`.
