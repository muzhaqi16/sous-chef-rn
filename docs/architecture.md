# Architecture

How Sous Chef is built and organized. This is the orientation document — read
it first, then follow the links into the deep dives.

- [The shape of the app](#the-shape-of-the-app)
- [Layers](#layers)
- [Dependency rule](#dependency-rule)
- [Feature modules](#feature-modules)
- [State: three systems, one rule](#state-three-systems-one-rule)
- [The data layer](#the-data-layer)
- [Offline-first](#offline-first)
- [Data ingestion seams](#data-ingestion-seams)
- [Navigation](#navigation)
- [The UI layer](#the-ui-layer)
- [Code conventions](#code-conventions)
- [Directory map](#directory-map)

---

## The shape of the app

Sous Chef is a **GraphQL client**. Every piece of durable data — pantry items,
lists, recipes, meal plans, homes — lives on the backend API. The app's entire
job is to make remote data behave like local data: instant on cold start,
writable while offline, and consistent across everyone in a shared home.

That goal drives most of the architectural choices below.

Each scope the device holds is rows in the local replica, which the feed keeps
in step with the server and every write lands on first; Apollo carries requests
and caches only what is read online (`docs/data-tiers.md`). The domain,
the app's own types and pure rules, sits beside this stack: everything above
imports it, and it imports nothing below (§ Dependency rule).

```
┌─────────────────────────────────────────────────────────┐
│  Screens & components  (features/, screens/)            │
├─────────────────────────────────────────────────────────┤
│  Hooks — view models: the app's values and callbacks    │
├────────────────────────────┬────────────────────────────┤
│  Data layer                │  Zustand                   │
│  ├ replica: the device's   │  device & UI state         │
│  │  rows (SQLite, Drizzle) │  ├ selections              │
│  ├ feed + offline queue    │  ├ preferences             │
│  └ Apollo: transport and   │  ├ auth session            │
│     online-only cache      │  └ network status          │
├────────────────────────────┴────────────────────────────┤
│  SQLite · MMKV (persistence) · Keychain (secrets)       │
├─────────────────────────────────────────────────────────┤
│  GraphQL API  (HTTP + WebSocket)                        │
└─────────────────────────────────────────────────────────┘
```

---

## Layers

Every production file in `src/` belongs to one of two layers:

- **core** runs without React Native. It holds the data layer, state, copy and
  domain logic, and loads in node with nothing from a device.
- **mobile** is the React Native app: screens, components, navigation, device
  services and the composition root.

The core is this app without React Native, not a kit for any app: it knows
pantries and recipes. Its flows run in node with no device, and a second host of
Sous Chef could run it. Its hooks have no hand-written `useMemo` or
`useCallback` and take stable identities from the React Compiler, so a host
that skips the compiler changes the core's behaviour
(`__tests__/core-portability/portabilityTransform.test.ts`). A host defines
`__DEV__` and starts the core through `src/bootstrap/` (the composition root,
below).

The core is every path `tsconfig.core.json` includes, grouped below; mobile
is every other production file in `src/`: the app shell (`app`, `assets`,
`components`, `constants`, `context`, `native`, `navigation`, `screens`,
`styles`), the device services, the UI and device hooks, the theme runtime,
and each feature's screens, components, `ui`, `context`, `manifest.ts` and
`testIDs.ts`.

| Core                  | Paths under `src/`                                                                                                                                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| platform              | `platform/**`                                                                                                                                                                                                                          |
| apollo                | `apollo/**`                                                                                                                                                                                                                            |
| replica               | `replica/**`                                                                                                                                                                                                                           |
| bootstrap             | `bootstrap/**`                                                                                                                                                                                                                         |
| domain                | `domain/**`                                                                                                                                                                                                                            |
| entities              | `entities/**`                                                                                                                                                                                                                          |
| graphql               | `graphql/**`                                                                                                                                                                                                                           |
| i18n                  | `i18n/**`                                                                                                                                                                                                                              |
| config                | `config/**`                                                                                                                                                                                                                            |
| store                 | `store/**`                                                                                                                                                                                                                             |
| types                 | `types/**`                                                                                                                                                                                                                             |
| utils                 | `utils/**`                                                                                                                                                                                                                             |
| services/auth         | `services/auth/**`, `services/authService.ts`                                                                                                                                                                                          |
| services              | `services/subscriptions/**`, `services/telemetry/**`, `services/alertService.ts`, `services/destructiveConfirm.ts`, `services/errorService.ts`, `services/presentFailure.ts`, `services/toastService.ts`, `services/uploadTogether.ts` |
| hooks                 | `hooks/apollo/**`, `hooks/auth/**`, `hooks/data/**`, `hooks/deepLink/**`, `hooks/search/**`, `hooks/settings/**`, `hooks/utils/**`                                                                                                     |
| hooks/session         | `hooks/app/**`, `hooks/offline/**`, `hooks/subscriptions/**`                                                                                                                                                                           |
| theme/foundations     | `theme/foundations/**`                                                                                                                                                                                                                 |
| features/utils        | `features/*/utils/**`                                                                                                                                                                                                                  |
| features/domain       | `features/*/domain/**`                                                                                                                                                                                                                 |
| features/graphql      | `features/*/graphql/**`                                                                                                                                                                                                                |
| features/cache        | `features/*/cache/**`                                                                                                                                                                                                                  |
| features/data         | `features/*/hooks/**`, `features/*/offline/**`, `features/*/store/**`, `features/*/locales/**`, `features/*/constants/**`                                                                                                              |
| features/declarations | `features/*/manifest.static.ts`, `features/*/types.ts`, `features/*/pushCopy.ts`, `features/registry.static.ts`, `features/registry.cache.ts`, `features/registry.data.ts`, `features/registry.feed.ts`, `features/staticTypes.ts`     |

**Classify by folder; move only what mixes.** A file takes its layer from where
it sits, so a new file needs no registration, and a new folder is mobile until
`tsconfig.core.json` names it. A file that would need an exception moves to the
folder of its layer instead. `src/hooks/` has no files at its top level for that
reason.

The core list is `tsconfig.core.json`'s `include`, which `scripts/lib/layers.js`
reads for lint, Jest and scripts: the list that type-checks the core is the one
lint holds, and a file it does not name is mobile, so no file is in neither
layer or in both. A change to the core list or to the platform services updates
the table above or the services table below (`.claude/rules/platform.md`).

**The core is six parts, in an order.** Each part imports only itself and the
ones above it in this table, a type included, so a part can become a package by
moving its folders:

| Part     | Holds                                                                                                       | May use                 |
| -------- | ----------------------------------------------------------------------------------------------------------- | ----------------------- |
| ground   | `platform`, `types`, `config`, `i18n`                                                                       | itself                  |
| domain   | `domain`, and the `domain/` of each entity and feature                                                      | ground                  |
| helpers  | `utils`, `theme/foundations`                                                                                | ground, domain          |
| data     | `replica`, `apollo`, `graphql`, `store`, `services`, `entities`, `hooks`                                    | ground, domain, helpers |
| features | the rest of each feature's core folders (`hooks`, `utils`, `offline`, `cache`, `graphql`, `store`, copy, …) | all of the above        |
| start-up | `bootstrap`                                                                                                 | all of the above        |

A few files below the features list every one of them, so that a feature
registers nothing by hand: those `FEATURE_LISTS` names in `eslint/boundaries.js`,
and the generated list of mutations, which lint skips. Inside the data part
there is no order: sync, the stored rows and sign-in need each other.

The core is held three ways:

- **Lint** (`eslint/boundaries.js`). A `core` file, matched by path, may not
  import a local file outside the core, type imports included, whether by `import`, `import()` or `export … from`. Of
  packages it imports only `CORE_EXTERNALS`, and it names no host-only global
  (`window`, `navigator`, …), so `globalThis` it is, and none of Node's
  (`process`, `Buffer`, `require`, …), so build values come through the
  `environment` port. `CORE_PARTS` in the same file is the parts' order, and a
  core folder in none of them fails lint. `__tests__/lint/layerPolicies.test.ts`
  pins what is blocked.
- **Types** (`tsconfig.core.json`, part of `npm run typecheck`). Every core
  file, checked with no host's ambient types (`types: []`) and React Native's
  language level plus the DOM's, so a React Native or Node global, or a
  React-Native-only API shape, fails to compile. `__DEV__`, which every host's
  bundler defines, is declared in `src/platform/buildGlobals.d.ts`.
  Its `lib` follows React Native's (`toolchainFollowsReactNative.test.ts`).
- **At runtime** (the `core-portability` Jest project). A node environment with
  no React Native preset, where every React-Native-family package throws when
  loaded and the in-memory platform is installed. `coreLoadsInNode.test.ts`
  loads every core file, so a reach anywhere in its imports fails, naming
  the package it got to. Other suites there run core flows with no device: a
  sign-out with no host steps registered, and the meal-plan writes,
  rendered through a probe component with `react-test-renderer`.

### Platform ports

The core reaches the device only through ports in `src/platform/`, in two kinds.

**Services** are installed once by the host, before the core runs, with
`installPlatform()`. A core module reads one with `requirePlatform('<name>')`
where it uses it, never while it loads. The read throws
`PlatformServiceMissing` naming the service when the install has not happened
or left it out, so nothing degrades silently. Loading the core reads nothing:
`coreLoadsWithNothingInstalled.test.ts` loads every core file with nothing
installed, `installEvaluatesEagerly.test.ts` evaluates the native install the
way an eager bundler does, and `platformInstallOrder.test.ts` loads what
`index.js` imports before the install.

| Service               | What it is                                                 | Mobile adapter                                                               |
| --------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `environment`         | Build-time configuration (`Env`)                           | `env.generated.ts`, via `native/generatedEnv`                                |
| `keyValueStore`       | Synchronous storage, its readiness and recovery state      | MMKV (`native/storage/keyValueStore`)                                        |
| `backedUpStore`       | Synchronous storage in an unencrypted file backup carries  | MMKV (`native/storage/backedUpStore`)                                        |
| `secureStore`         | Session tokens, the durable device id, pending revocations | Keychain (`native/storage/secureStore`)                                      |
| `platformInfo`        | OS, installed version, emulator                            | `Platform`, react-native-device-info                                         |
| `appLifecycle`        | Foreground state and its changes                           | `AppState`                                                                   |
| `connectivity`        | Whether the network is up and reachable, and its changes   | NetInfo's `addEventListener`                                                 |
| `approximateLocation` | The device's approximate place, asked for on request       | `ApproximateLocationModule` (Core Location reduced accuracy, Android coarse) |
| `appLanguage`         | The phone's per-app language for the app                   | `AppLanguageModule` (AppCompat); iOS opens the app's Settings page           |
| `appearance`          | Applies theme and appearance; reports the phone's contrast | The Unistyles runtime; `AccessibilityInfo`                                   |
| `imagePrefetch`       | Warms the image cache                                      | `CachedImage`'s `preloadImages`                                              |
| `haptics`             | The feedback an action gives when it runs                  | `HapticService` (react-native-haptic-feedback)                               |
| `screenReader`        | Speaks a message to a running screen reader                | `AccessibilityInfo.announceForAccessibility`                                 |
| `reviewPrompt`        | Asks the OS for its rating prompt                          | `ReviewPromptModule` (StoreKit, Play In-App Review)                          |
| `installReferrer`     | Where the store says this install came from                | `InstallReferrerModule` (Play Install Referrer); none on iOS                 |
| `fileParts`           | Appends a picked file to a multipart body                  | `{ uri, type, name }`, streamed from disk                                    |
| `screen`              | Navigation intents and focus, as hooks run in a screen     | `useAppNavigation`, React Navigation's focus hooks                           |
| `rowDatabase`         | Encrypted SQLite databases, opened synchronously           | op-sqlite with SQLCipher (`native/storage/rowDatabase`)                      |

`src/app/installNativePlatform.ts` assembles the mobile adapters, and `index.js`
imports it right after the startup clock, the startup profiler and the crypto
polyfill (the `entryImportOrder` entry of `no-restricted-syntax` pins that). Each adapter delegates
through an arrow or a getter, so Metro's inline requires load a native module at
its first use, not during the install. `jest.setup.js` installs the in-memory
platform (`__tests__/helpers/memoryPlatform.ts`) the same way.

**Persisted stores hydrate when the host starts them.** Each Zustand store that
persists sets `skipHydration` and registers with `src/store/persistedStores.ts`,
so creating it reads nothing; `index.js` calls `startPersistedStores()` right
after the install, before any headless entry can load a store, and a store
created later hydrates as it registers.

**Presenters** are what the core asks a host to show: toast and alert requests
(`platform/presenters.ts`), which a host registers. `docs/ui-layer.md`
§ Presenters has the mobile side.

The `screen` service is hooks rather than an object to call: a screen calls a
data hook in its own body, above anything a context provider in it could wrap,
so the host supplies the hooks themselves. `#platform/screen` exports them.

---

## Dependency rule

Storage, the API and every library are details behind the app's own types. The
aim is that replacing one (SQLite, Apollo, GraphQL for REST, Zustand), or
reusing the code against another API, changes the data layer and not the
screens, hooks, rules or tests; a hook that still runs an online read through
Apollo changes with it. It is the dependency rule of Clean Architecture and of ports and
adapters, applied to the folders the app already has. It is a second axis beside
core and mobile: a file has a place on both.

```
presentation  -->  hooks (view models)  -->  domain  <--  data layer
                                                              |
                                          replica, Drizzle, Apollo, MMKV, generated types
```

### Where each folder sits

| Folder                                                                                                                                                                  | Role                                   | May import                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a feature's or entity's `domain/`, `src/domain/`                                                                                                                        | domain: the app's types and pure rules | domain, `src/types`, `src/constants`, `src/i18n/types`, pure libraries (`date-fns`, `fraction.js`, ids, hashes); no `src/utils`, React, React Native, Apollo, `#graphql`, generated file, replica, Drizzle or Zustand |
| `screens/`, `components/`, `ui/`, `context/`, `src/components/`                                                                                                         | presentation                           | domain types, its feature's hooks, an entity data module's read hooks, other features' public API, the kit, named store hooks                                                                                         |
| `hooks/`, `src/hooks/` (not `src/hooks/data/` or `src/hooks/apollo/`), a `use*.ts` beside a component                                                                   | view models                            | domain, data modules, presentation-side libraries; Apollo for an online-only read until that read moves                                                                                                               |
| `offline/`, `cache/`, `graphql/`, `src/entities/<entity>/` (its data module and generated files), `src/hooks/data/`, `src/hooks/apollo/`, `src/replica/`, `src/apollo/` | data layer                             | anything                                                                                                                                                                                                              |
| `store/`, `src/store/`                                                                                                                                                  | app state                              | as § State says                                                                                                                                                                                                       |
| `src/utils/`, a feature's `utils/` and `types.ts`, `src/{types,constants,context,navigation,config,i18n,styles,theme}/`                                                 | support code                           | domain types and values passed in; no storage, transport or generated module (`sous-chef/support-imports`)                                                                                                            |

- **An entity's data module** is `src/entities/<entity>/<entity>Data.ts`. It
  exports read hooks under the app's names (`usePantryItem(id)`) and the
  commands that write the entity, and maps generated row and GraphQL types to
  the domain's. A feature-only read lives in the feature's `offline/`.
- **A domain type is written by the app**, under the app's name, matching the
  API's only where the two coincide (the signed-in `User` is `Account`). It
  holds what the app reads, with no `version`, `__typename` or copied-out
  column. The data module maps where the API's name or shape differs
  (`itemName` is `name`, `packageSize.value` is `netWeight`).
- **A write takes ids and values.** The data layer reads the `version` lock when
  it sends. A write that must catch a change made while the person looked
  (stock check, recipe form) takes an opaque `Seen` token, minted by the data
  module's `see(record)` from the read the person looks at.
- **Tests check behaviour**: what the person sees, what a hook returns, or what
  the server received, over the in-memory replica and a fake server. A cache or
  store is asserted only in its own data-layer tests.

### The worked example: pantry items and batches

`src/entities/pantryItem/` is the first entity moved whole. A new entity, or a
change that converts one, has the same parts; what they share is the replica's
(`useRow`, `useRows`, `heldRow`, `mapRows` in `src/replica/`), used and never
copied.

- **Domain types** (`domain/pantryItem.ts`): `PantryItem` and
  `PantryItemBatch`, `readonly`, holding what the app reads under its own
  names. A nested shape is a type of the app's (`Amount`, `Measure`, `Unit`,
  `Money`) in the domain of the concept it belongs to (`src/domain/`,
  `src/entities/unit/domain/`). An enum is a string union there
  (`BatchStatus`); codegen emits schema enums as string unions too, so a
  generated value passes into the domain's unchanged.
- **Reads** (`pantryItemData.ts`): `usePantryItem(id)` and
  `usePantryItemBatch(id)` return the app's type, or `null` until the device
  holds the record whole; `usePantryItemBatches(pantryItemId)` returns a list
  that keeps each record's object identity across reads (`mapRows`), so a list
  re-renders only the row that changed. The mappers (`toPantryItem`) stay
  private to the module.
- **Writes** sit in the same module: `useOpenPantryItemBatch().openBatch(id)`
  takes an id, shows the change at once and resolves whether it stands. Its
  descriptor (`pantryItemWrites.ts`) and document (`pantryItemWrites.graphql`)
  sit beside it; the feature lists the descriptor in its `*_ROW_WRITES`.
- **Components call the data module** (`BatchListItem` reads
  `usePantryItemBatch(id)`). A view-model hook is written where it adds logic,
  never as a pass-through.
- **Rules are pure functions in the entity's `domain/`**: the order batches
  are used in is one function (`byUseOrder`, `domain/packages.ts`), read by the list and
  the history alike.
- **Tests** seed through builders in the app's terms and render on the device
  (`docs/development.md` § On the device): `BatchListItem.test.tsx`,
  `useOpenPantryItemBatch.test.ts`.

### Getting there

The rule arrived after most of the code, so the code reaches it in steps
(Strangler Fig, not a rewrite):

- **New code follows it from its first file**; lint holds that as each rule
  lands.
- **Old code moves when a change touches it**: the prop that takes a row type,
  the hook that queries storage, the write that passes `version`, the test that
  mocks Apollo. Callers move only when the change needs them.
- **A shared mechanism changes on one feature first**, and its contract is fixed
  before the rest move, so features are not rewritten twice.

The larger pieces start when something calls for them, each as its own change:

| Piece                                                                                                                                                              | Starts when                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| The outbox saves commands in the app's words, in SQLite, in the same transaction as the row change; one translator per API sends, pulls and answers online reads   | the next API contract change that forces a queue migration, or reuse against a second API |
| Repository contracts and their injection                                                                                                                           | a second implementation exists                                                            |
| Online reads leave hooks for the data layer                                                                                                                        | another client or REST is chosen, or a converted hook's online read is in the way         |
| The kit, the copy engine and start-up apart from Sous Chef, and the native ids generated (§ Starting another app from this code)                                   | a second app is being built                                                               |
| The core as packages: ground, domain and helpers in one (the rules and the look, with no database or network), data, features and start-up in the other (§ Layers) | the web app is being built                                                                |
| A feature converted whole                                                                                                                                          | little of it is left to convert                                                           |

Where a decision could go either way, take the one closer to that end state.

---

## Feature modules

Everything user-facing lives in a self-contained module under `src/features/`:

```
src/features/pantry/
├── screens/       # Navigation entry points, and the hooks tied to the phone
├── components/    # Feature UI, and the hooks tied to the phone
├── domain/        # The app's types and pure rules (core)
├── hooks/         # Data + behavior (core)
│   └── mutations/ # Internal mutation primitives
├── graphql/       # Operations and shared fragments
├── context/       # Feature-scoped React context
├── utils/         # Wording and helpers, and each form's `*FormConfig.ts` (core)
├── types.ts       # Shapes the core produces and the UI renders
└── manifest.ts    # What this feature contributes to navigation
```

A feature splits along the layers too (§ Layers). `hooks/` is core, and holds
every hook that reads data, its query beside it. A hook that renders, picks an
icon, shapes FlashList rows, opens a screen or reaches a device API sits beside
the screen or component that uses it. A shape both sides read, such as a unit a
picker lists, is declared in the feature's `types.ts`, never in the component
that renders it.

One question decides where a piece goes: **would a second screen doing the same
job have to give the same answer?** If so it is core:

| It is                                                                                              | It goes to                                             |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| A decision about the data                                                                          | `domain/`, or `src/domain/` when two features share it |
| The words for a fact, given the translator                                                         | `utils/`                                               |
| A form's values, schema, defaults and what it saves                                                | its `*FormConfig.ts` in `utils/`                       |
| Reading data, a form's behaviour, or a save of several steps                                       | `hooks/`                                               |
| Drawing, icons, colours, gestures, menus, the camera, tours, which sheet is open, opening a screen | stays with the phone                                   |

The core says what, and the phone picks how it looks: a rule returns the facts,
never a component's props. A short press handler that calls one command and
tells how it went stays in its screen.

Each feature declares itself through a **manifest**, and
`src/features/registry.ts` holds the canonical list. Navigation iterates the
registry to build tabs — nothing else knows the feature list:

```ts
export const pantryFeature: FeatureManifest = {
  id: 'pantry',
  tab: {
    screenName: 'Pantry',
    title: 'navigation.tabs.pantry',
    order: 10,
    stack: PantryStack,
  },
};
```

There are fourteen: `today`, `pantry`, `shoppingList`, `recipes`, `mealPlan`,
`home`, `barcode`, `notifications`, `profile`, `catalog`, `receipts`, `auth`,
`onboarding`, `devtools`. Only the first five declare a `tab`; the rest are
reached from headers, buttons, push taps or the root navigator's groups. What
removing one takes: § Starting another app from this code.

### Five registries

The feature list exists five times, split by who reads it and when:

- `registry.ts` (`FEATURE_REGISTRY`) — the screen-bearing manifests, which the
  tab bar is built from.
- `registry.static.ts` (`STATIC_FEATURE_REGISTRY`) — every feature as the APP
  SHELL sees it: feature locales for i18n init and push-notification routes,
  declared in each feature's `manifest.static.ts`. Its consumers run on the
  LAUNCH path, and importing the screen-bearing registry there pulls the whole
  component graph in with them. The launch-path policies (`LAUNCH_PATH`,
  `eslint/boundaries.js`) fail when a static manifest reaches a file off that
  path or React, and `npm run check:dead-modules` when the registry leaves a
  static manifest out.
- `registry.cache.ts` (`FEATURE_TYPE_POLICIES`) — each feature's cache type
  policies, read by `src/apollo/cache.ts`. A list of its own rather than a
  manifest field, because policies on a static manifest drag the queue store,
  the Zustand store and `apollo/client` into i18n init; the launch-path
  policies hold that line.
- `registry.data.ts` — each feature's part in the write kernel: its local-first
  writes and how the queue restates and settles its replays, keyed by operation
  in `localWriteRegistry`, `preparationRegistry` and `replayRegistry`.
- `registry.feed.ts` — each feature's feed adapter, read by `feedRegistry`.
  Apart from `registry.data.ts` because a feed reads the write kernel: one
  module holding both loads in a cycle (`npm run check:import-cycles`).

The kernel (`src/apollo`) reads features only through these registries.

What holds the split is its gates, not a measured launch time:
the launch-path policies (what i18n init loads imports only itself, and no
React), knip (every static manifest is in the static registry), the layer
policies (`coreLoadsWithNothingInstalled.test.ts` and
`boundaries/dependencies`), and `npm run check:import-cycles` (the data and
feed registries kept apart).

A feature that needs shell wiring adds to its `manifest.static.ts`; it never
adds an import of the screen-bearing registry to a launch-path module.

### The public API boundary

A feature is a module with a public surface. Reaching past it is blocked by
ESLint (`boundaries/dependencies`). The one statement of what is internal is
`BOUNDARY_ELEMENTS` in `eslint/boundaries.js`, which classifies every `src`
file (`boundaries/no-unknown-files`; the layers select by path so they do not
count):

- **Internal:** `context/`, `utils/`, `components/`, `cache/`,
  `hooks/mutations/` and `graphql/`. A component two features want is a kit component; an operation
  another feature needs is sent through the owner's hook, never copied.
- **The data layer's only:** `offline/`. A feature's replay preparers and
  reconcilers say what its queued mutation means; the queue takes them from the
  feature lists (§ Layers), and other features may not import them.
- **Public:** everything else — `screens/`, top-level `hooks/`, `ui/`,
  `store/`, `testIDs.ts`, `manifest.ts`, `types.ts`, and the types of
  `*Fragments.generated.ts`. A feature store MUST call
  `registerSessionScopedStore`: `SESSION_SCOPED_STATE` only reaches the root
  store. One that persists does so through `persistStore`
  (`#store/persistedStores`), whose `name` is a `SessionScopedPersistedKey` or a
  `KeptPersistedKey` (the `zustand/middleware` `persist` import ban and
  `no-restricted-syntax` `rawPersist`).

This section gives the reasoning; it does not keep a second copy of the list.

Shared UI atoms, molecules, organisms, and templates live in `src/components/`,
beside `providers/` and `performance/`. That is the whole taxonomy — there is no
`base/`, `charts/`, `modals/`, `navigation/` or `settings/`. A component's tier
follows from what it RENDERS, not from taste (`src/components/atoms/README.md`):
`DataStateView` is an organism, because it routes between Loading, Error and
Empty, which are molecules themselves. UI one feature renders stays in that feature's
`components/` (the pantry form is `src/features/pantry/components/form/`).
Shared hooks live in `src/hooks/`, which holds only what more than one feature
uses. A hook one feature owns lives in that feature, and shared code never
imports its internals (`boundaries/dependencies`).

**Features depend one way.** `FEATURE_ORDER` (`eslint/boundaries.js`) lists every
feature, and each imports only the ones before it, a type included. None is in a
loop, and a later one changes or goes without touching an earlier one. An import
the other way has two ways out:

- **Move it down.** What both need goes into the earlier feature, an entity or
  `src/domain/`.
- **Take it as a prop.** An earlier screen that shows a later feature's UI takes
  the component as a required prop, and `src/navigation/` fills it in
  (`composedScreens.tsx`, `stacks/PantryStack.tsx`). A missing one does not
  compile.

The order covers imports in production files. A screen opens any route by name
through `useAppNavigation`, and a test may set up any feature.

The policy on internals matches a feature by CAPTURE — "an element whose captured
`featureName` differs from the importer's" — so it is one rule rather than a pair
of zones per feature, a feature is covered the day its directory exists, and a
directory that does not exist yet is already inside the boundary. A type-only
import of a generated fragment is `dependency.kind`, not a per-feature
exception list.

`src/config/appConfig.ts` is the fork-point: identity, deep links, brand colour,
the keychain namespace and the flags below. The languages that ship are
`SUPPORTED_LANGUAGES` (`src/i18n/config.ts`).

A whole feature has no switch. A capability inside one is switched by `featureFlags`
(`src/config/featureFlags.ts`): a closed `FeatureFlag` union, each flag with a
default, so deleting a flag fails typecheck at every read. The fork's
`appConfig.featureFlags` overrides the default, and a build's `FEATURE_FLAGS`
env value (`pantrySuggestions=off`) overrides both. Code reads a flag only
through `useFeatureFlag`. A flag the server owns
(`src/config/serverFeatureFlags.ts` maps each `FeatureFlagName`) is on only where
the build allows it AND the user's `me.featureFlags` entry is `enabled`, which is
true exactly when its state is `ON`: a feature that needs a plan the user lacks
(`UPGRADE_REQUIRED`) reads as off. It is off until the first answer, and the
cached answer holds offline; a `FEATURE_DISABLED` or `PREMIUM_REQUIRED` refusal
re-reads it (`errorLink`). A flag that changes a single condition is read where
that condition is. A flag that adds UI or a handler is a seam: its hook returns
what plugs in, or null, and the caller uses that:

- the existing component takes it as an optional prop, and renders as before
  without it (`RecipeIngredientList`'s `onPasteIngredients`, from
  `useIngredientPasteSheet`);
- a component or a handler takes the old one's place (`useReviewedMealCook`,
  `useStillGood`);
- or a decision picks between the code that predates it and the new code, each
  a separate hook (`useRecipeDiscovery` over `useCatalogDiscovery` and
  `usePantrySuggestions`).

With the flag off, the feature does what it did before the capability existed. The keychain strings
are held by `src/native/storage/__tests__/keychainUpgrade.test.ts`, which reads what the shipped
build stored under them: the OS keychain is keyed by service name, so changing one on a shipped
app signs every user out silently.

`src/app/` is the composition root: the modules that assemble the mobile host —
the platform install, the Apollo client built over the native socket
(`apolloClient.ts`), and the session and start-up steps this device adds
(`mobileSessionHost.ts`, `mobileStartupHost.ts`). What every host runs to start
the core is `src/bootstrap/`, a core folder: `startCore` (the persisted stores
and the client's resync sources), `useCoreReady` (the cache restored before the
first query), `useCoreLifecycle` (the lifecycle hooks and the start-up sequence,
around a `StartupHost`), and the providers that pick the default home and
mount the change feed. Both know which features exist, so they sit outside
the kit rather than being excused from its rule; a sibling host reuses the
bootstrap and writes its own `src/app/`.

`src/components/` and `src/hooks/` together are the **kit** — the layer a sibling
app reuses wholesale. It does not import `#features/…` (a
`boundaries/dependencies` policy in `eslint/boundaries.js`), own a `.graphql`
document, or carry a file named after a domain. Only the import direction has a
gate; the `.graphql` and naming halves are held by review.

The **kernel** (`src/apollo/`, `src/store/`, `src/utils/`, …) carries no module
NAMED after a feature either. The offline queue replays every feature's writes,
i18n bundles every feature's copy and the change feed lands every feature's
scopes, so it reaches the features through their lists alone (§ Layers), and
their `domain/`. The per-feature navigation stacks in `src/navigation/stacks/`
are exempt by design.

**A module in the shared layers is there because more than one feature uses it.**
Reach counts TRANSITIVELY — a hook used only by an atom that only pantry renders
belongs to pantry too. A module with a single consumer is one to move.

`src/domain/` is the exception the rule needed: logic several features share, in
neither a domain-free kit nor one feature's internals. Admission is by the same
consumer count — two or more features, or it belongs in the one that uses it.

`src/entities/<entity>/` holds an entity several features write or read: its
reads, and the cache writers, local-first write descriptors and documents they
share, such as `shoppingList` and `pantryItem`. A write only one feature makes
stays in that feature. Every feature may import an entity; it imports no feature
(`eslint/boundaries.js`). Admission is the same consumer count.

Every feature has the same shape:
`manifest.ts` (whose `id` equals its directory name), `screens/`, `hooks/` and
`components/`, and a feature with more than one screen declares
`screens/registration.ts`. A `.graphql` document beside its consumer is the
convention, not a deviation — see § Fragments.

A phone service may import a feature's `offline/` and `graphql/`: a push is
shown from what its feature holds, and a generated document is typed and free of
side effects. `context/`, `utils/` and `hooks/mutations/` carry behaviour and
stay private. Tests are exempt — a cache test has to import the fragment it
exercises.

`src/screens/` holds only `SplashScreen` and `NotFoundScreen` — the two the app
shows before any feature is reachable. Auth and onboarding are features like
every other, with their own data layer; their stacks in
`src/navigation/stacks/` spread a `screens/registration.ts` the feature owns.

Their session PRIMITIVES stay in the kernel, which is a different question from
where their screens live: `src/graphql/operations/auth` is imported by
`refreshToken.ts` and `authService.ts`, and `useIsLoggedOut` and
`useEmailVerification` are read by every feature. `auth` and `onboarding`, like
`home`, `profile` and `notifications`, name a concept every app of this shape
has, so a shared module named for one is not by itself evidence of feature
coupling.

### Starting another app from this code

No second app exists, so nothing is packaged for one. A copy of this repo becomes
one by deleting features, in this order:

1. **Set the API first.** `src/utils/environment.ts` falls back to Sous Chef's
   addresses, so an unset variable sends the new app's traffic there.
2. **Set the identity**: `src/config/appConfig.ts`, `app.json` and
   `src/assets/appAssets.ts`, then the native projects and the release setup.
   This finds every other file that names this app or its owner:

   ```bash
   git grep -IliE 'souschef|sous[ -]chef|muzhaqi' -- . ':!docs'
   ```

3. **Choose the features.** Keep the start of `FEATURE_ORDER` and delete the
   folders after it: no kept feature imports a deleted one. A feature from the
   middle can go too; the later ones that import it are then edited. `profile`
   and `notifications` need the grocery features before them.
4. **Edit the wiring** that names them: `FEATURE_ORDER` and the file lists in
   `eslint/`, the registries in `src/features/`, `src/navigation/`,
   `src/i18n/localeTypes.ts`, `src/store/sessionScopedStores.ts`, `App.tsx`,
   `src/bootstrap/`, and `src/services/` for sign-in and push.
5. **Remove the links.** Delete each gone route's method in
   `src/hooks/navigation/`, and the compiler lists its callers. It cannot list a
   button that opens a part navigation fills in: a recipe's calendar button
   (`useRecipeHeaderActions`).
6. **Run `npm run codegen`, then `npm run typecheck`**, and fix what is left.
7. **Fix the tests.** `__tests__/helpers/` and `e2e/` use features as fixtures.
8. **Find what no compiler reads.** `git grep 'features/<name>'` lists the
   scripts and lists that still name a deleted folder, and
   `npm run check:dead-modules` what nothing uses any more.

### Import aliases

`tsconfig.json` `paths` is the single source of the `#` aliases.
`babel.config.js` and `jest.config.js` derive theirs from it through
`scripts/lib/aliases.js`, and ESLint reads it via `import/resolver.typescript`.
Separately maintained lists drift, each with its own matching semantics, and an
alias present in `tsconfig` alone type-checks and then fails to resolve at
runtime — so an alias is added in that one place.

---

## State: three systems, one rule

**The rule: if the server owns it, the local replica holds it for a scope the feed
carries, and Apollo for the rest. Otherwise Zustand owns it.**

|              | Local replica (`src/replica/`)                                                      | Apollo Client                                     | Zustand (`useAppStore`)                                                        |
| ------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------ |
| Owns         | Lists, pantries, homes, meal plans and templates, the account and its notifications | Recipes, stores, search and other online reads    | Selected home/pantry/list, preferences, auth session, network status, UI flags |
| Persisted to | Encrypted SQLite, filled by the change feed                                         | MMKV via `cache.extract()` / `cache.restore()`    | MMKV via `zustandStorage` (tokens go to Keychain)                              |
| Read with    | `useRow` / `useRows` / `heldRow`, or Drizzle via `rowDb`: row types, whole          | `useQuery` / `useFragment` / `cache.readFragment` | Named hooks from `#store/useAppStore`                                          |

Notifications are the worked example of that rule. The feed, each row's
read-state and the unread count are server state, so they are the account's
rows and nothing else: the count is read from them, so a mark-read from this
device and one the feed brings from another can never leave the row and the
badge disagreeing. What stays in Zustand, in the feature's own store, is the one
part no row can hold: `openedFromPush`, the notification a tapped push opened before the
signed-in app was there to mark it read.

### Reading from the store

The store exposes **named hooks** — use them. They wrap a pre-built selector so
components only re-render when that slice changes:

```ts
import { useUser, useSelectedHomeId, useIsOnline } from '#store/useAppStore';

const user = useUser();
const homeId = useSelectedHomeId();
const isOnline = useIsOnline();
```

Grouped hooks (`usePantryState`, `useHomeState`, `useNavigationUtils`, …) use
`useShallow` internally, so destructuring several related values costs one
subscription.

How the app looks (theme, text size, haptics) is read from
`#store/displaySettings`, in React and outside it. It is its own module so that
showing text does not load the session's store.

A selection with no named hook gets one, added to `#store/useAppStore`; outside
React, a named reader or action goes in the store's accessor files. Nothing
outside the store folders imports a store itself (`useAppStore`, `useStore`,
`storeApi`, a feature's `use…Store`): `sous-chef/store-access` holds it, so a
store's shape and Zustand's API stay inside it, and no component subscribes to
the whole store.

### Slices

The root store (`src/store/index.ts`) is made of the slices in
`src/store/slices/`: auth, preferences, app, navigation, UI, tutorial, telemetry
and network. `resetManager.ts` coordinates clearing them on logout.
Notifications and the barcode scanner are their features' own stores (below),
and performance metrics are a store apart (`src/store/performanceStore.ts`), so
a metric write re-renders nothing in the app.

Session tokens are written through to the **Keychain**, not MMKV — see the
`authSlice` write-through and hydration ordering.

### Feature-owned stores

State nothing outside a feature reads lives with that feature rather than as a
root slice.
`SESSION_SCOPED_STATE` in `resetManager.ts` reaches only the ROOT
store, so a feature store that does not call
`registerSessionScopedStore(name, reset)` keeps its data across a sign-out with
nothing failing. `sessionEndLeavesNoData.test.ts` and
`sessionEndClearsPersistedFeatureStores.test.ts` assert a populated feature
store is emptied by `LOGOUT`. A persisted one persists through `persistStore`
(`#store/persistedStores`), whose `name` is a `SessionScopedPersistedKey`, which
a session end deletes, or a `KeptPersistedKey`; zustand's own `persist` is
banned elsewhere (`no-restricted-imports`, and `no-restricted-syntax`
`rawPersist`).

---

## The data layer

### Codegen, not hand-written types

`.graphql` operation files sit next to the component or hook that uses them.
`npm run codegen` takes the installed API schema package's schema, then emits a `TypedDocumentNode` and
TypeScript types into a sibling `*.generated.ts`:

```
useProductOrigin.ts
useProductOrigin.graphql         # fragment useProductOrigin_item on Item
useProductOrigin.generated.ts    # generated
```

Codegen output is gitignored and rebuilt — by CI, and by the `npm run codegen`
that setup already asks for. Two generated files are tracked, because nothing
else carries what they hold: `schema.graphql`, where an API schema version's
change lands in the branch, and `src/replica/releasedTables/<version>.json`, the
tables that version ships. CI fails when either is stale (`pr-checks.yml`).

`npm run lint` validates every `.graphql` file against the checked-in schema through
`@graphql-eslint`'s `flat/operations-recommended`, so a renamed or newly
deprecated server field, an undefined variable, a missing required argument or an
unspreadable fragment surfaces at lint time rather than as a surprise codegen
failure later. `no-unused-fragments` is off: most fragments are read from
TypeScript through `readFragment`, which it cannot see, so review holds every
fragment to an operation or its generated `…FragmentDoc`
(`.claude/rules/data-layer.md`).

`naming-convention` keeps the preset's operation and variable casing but not its
fragment rule: fragments here are `<consumer>_<entity>`, and its `Get` prefix ban
does not apply.

The schema reaches the parser as `parserOptions.graphQLConfig` in
`eslint/project.js`: graphql-eslint@4 has no flat `schema` option and errors at
PARSE time when one is present, which reads as every document failing rather than
as a config problem. `documents` is set alongside it because the cross-document
rules report nothing without it.

### Fragment colocation and data masking

`dataMasking: true` is on globally. The hook that owns an online read owns its
fragment (`<Consumer>_<entity>`), reads it through `useFragment`, and returns the
app's values; a query spreads the fragments of the hooks it feeds, and a
component owns no fragment (§ Dependency rule). A row the device holds is read
by its entity's data module, never through a fragment. Components that still own
a fragment move when a change touches them.

One rule worth internalizing: **any selection set on a type that has an `id`
must select it directly** — spreading a fragment that selects it is not enough.
`@graphql-eslint/require-selections` asks for the `id` but accepts one inside a
spread; `sous-chef/selects-key-field-directly` holds the direct half. Masking hides the
fragment's fields from the parent, including the key field — without an explicit
`id`, `cache.identify` warns and returns `undefined`, and `useFragment` reads
nothing.

Full guidance — fragment composition and masking templates
([§ Fragment Composition & Data Masking](apollo-client-patterns.md#fragment-composition--data-masking)),
cache update patterns, optimistic responses, fetch policy decision trees,
subscription handling — is in
**[`apollo-client-patterns.md`](apollo-client-patterns.md)**.

### Client defaults

Set in `src/apollo/defaultOptions.ts` (`dataMasking: true` in `src/apollo/client.ts`):

|                          | Default             | Why                                                                          |
| ------------------------ | ------------------- | ---------------------------------------------------------------------------- |
| `watchQuery.fetchPolicy` | `cache-and-network` | Paint from the persisted cache immediately, refresh in the background        |
| `query.fetchPolicy`      | `cache-first`       | A one-shot read works offline; a caller needing fresh data opts out          |
| `errorPolicy` (all)      | `all`               | Partial data + errors both reach the hook, instead of errors swallowing data |

The `query` defaults are held by a `satisfies` in `defaultOptions.ts`; a caller
that opts out of `cache-first` is named, with why, in the `oneShotNetworkOnly`
allow in `eslint/project.js`.

### Links

`src/apollo/links/` composes the request pipeline: auth and token refresh,
persisted queries, retry, offline reads, API reachability probing and
circuit breaking, network status, telemetry, error handling, and the WebSocket
link for subscriptions. Session end, token rotation, and the WebSocket
close-code verdicts are covered in
[`session-and-transport.md`](session-and-transport.md).

### Pagination

Connections paginate through `usePagination` (`src/hooks/utils/usePagination.ts`)
with `PaginationFooter` (`src/components/atoms/PaginationFooter.tsx`) as the
list footer. It reads each next page with `fetchPage` (`src/hooks/utils/fetchPage.ts`)
beside the list's watcher, from the `observable` its `useQuery` returns:

```tsx
const { data, loading, observable, refetch } = useQuery(ListDocument, {
  variables,
});
const { hasMore, loadMore, isLoadingMore } = usePagination({
  pageInfo: data?.itemsConnection?.pageInfo,
  loading,
  itemCount: items.length,
  observable,
  cursorVariableName: 'cursor',
  restart: refetch,
});

<FlashList
  data={items}
  onEndReached={loadMore}
  onEndReachedThreshold={0.5}
  ListFooterComponent={
    <PaginationFooter
      hasMore={hasMore}
      isFetchingMore={isLoadingMore} // only shows the indicator mid-fetch
      itemCount={items.length}
      SkeletonComponent={PantryItemSkeleton}
      skeletonCount={3}
    />
  }
/>;
```

Always pass `isFetchingMore` — without it the footer falls back to `hasMore`
and shows persistent skeleton rows at the bottom of a list that merely _has_
another page, which reads as flicker.

A connection needed whole, such as a plan's figures or a template's use, reads
its later pages with `useRemainingPages` (`src/hooks/utils/useRemainingPages.ts`).

New paginated connections use `mergeConnectionByNodeId()` for merge logic, and
`extractNodes()` to read edges.

---

## Offline-first

Where offline data lives is [`data-tiers.md`](data-tiers.md):
every entity a person changes offline is a row in the local replica
(`src/replica/`), filled by the server's change feed, and Apollo is the
transport and the cache for online-only data, with one copy per held instance.

Three mechanisms, working together:

**1. Cache persistence.** The Apollo cache, online-only data, is written to MMKV verbatim via
`cache.extract()` and restored with `cache.restore()` on launch
(`src/apollo/offline/ApolloCachePersistence.ts`). No transformation — connection
fields (`edges`, `pageInfo`) are preserved, so queries resolve from cache
instantly on cold start. `cache-and-network` then refreshes in the background;
brief stale pagination state is expected and self-corrects.

**2. A mutation queue.** `src/apollo/offlineQueue/` intercepts mutations while
offline and replays each as the canonical mutation it was queued as, each safe
to send again, when the device reconnects. Writes apply to the device's rows
**before** firing (local-first) rather than via `optimisticResponse`, because
Apollo tears optimistic layers down when a mutation "completes" — and offline,
completion is the queue's null result, which would visibly revert the change
while it sits queued.

Because there's no refetch to paper over gaps offline, **a created row is
complete**, built as its table's row type: every column from what the create
knows, else an online answer, else its table's default, and its answer states
every column it lands
(`__tests__/apollo/optimisticEntityCompleteness.test.ts`).

**3. The change feed.** One subscription, `FeedPokes`
(`src/apollo/feed/feed.graphql`), names the scopes that changed and carries no
row. The feed (`feedEngine.ts`) then pulls those scopes' changes and lands them
as rows, so a lost poke only delays a pull.

The user-visible surface is the offline banner (offline / server unreachable /
_N_ pending / back online). Offline is detected, never a setting.

Deep dive: **[`local-first-architecture.md`](local-first-architecture.md)**.

---

## Data ingestion seams

Data enters the catalog and the pantry through a handful of shared seams. Each
seam has one home, and a new source extends it rather than adding a parallel
path. The API and the admin app own the server side; this client never edits
those repos.

| Seam                                                                                                                                                    | A new source                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The intake expiry default: `today` on every intake input, read by the server's shelf-life resolver                                                      | sends `today` from its intake hook; supplies shelf-life data to the resolver                                                                                                                                             |
| `CatalogResolutionService` and its ordered steps; GTIN equivalence                                                                                      | adds one resolution step                                                                                                                                                                                                 |
| Survivorship engine, admin field overrides, provenance, refresh scheduler, review queue                                                                 | adds a mapper and its precedence entries                                                                                                                                                                                 |
| The barcode miss/result flow; the embedding model                                                                                                       | reaches the scan through a resolution step, never its own lookup                                                                                                                                                         |
| `receipts` feature; the add sheet's receipt action; `usePantryIntake`; `ReceiptParser`                                                                  | implements `ReceiptParser`                                                                                                                                                                                               |
| Stock writes: `stockAmountOf` / `boughtAmountOf` (`src/domain/stockAmount.ts`), the one create `usePantryIntake` and the one restock `usePantryRestock` | states what was bought through `stockAmount.ts` and writes through those two hooks, never its own mutation (a confirmed receipt alone goes as one check-in, below); a count naming no unit goes through `boughtAmountOf` |
| Per-language names (`displayNames`, read through `useCatalogName`) and search                                                                           | adds names as synonyms in their language                                                                                                                                                                                 |

**Receipt reading.** The phone reads a receipt first, by the rules the server reads with (`@muzhaqi16/receipt-rules`, pinned to an exact version), and the server reads only what they refuse. Every reading is in the API's shape, and `fromServerReceipt` copies its lines and adds none of its own.

- The rules read the redacted pages (`readOnPhone`), the text their corpus holds. The day is read before redaction, by the package's `readReceiptDate`, because tills print it below the payment block.
- Where the `deviceReceiptModel` flag is on (off by default) and the phone's model is available, the model reads at the same time. Its reading is held to the same check (`checkOnPhone`, the package's `checkReading`).
- The first reading that adds up is the receipt's (`parsedBy: 'device'`), its store taken from the reading's merchant. The draft is then parsed, so no server parse is asked, and any photos prepared for it are deleted unsent. The rules answer in milliseconds, so the model is waited for only once they refuse.
- A reading's verdict is stored with it (`draft.totalsGap`): the server's `TOTALS_MISMATCH`, or the rules' refusal. The review shows it and never adds up the lines itself. With the server's reading off (`receiptParsing`), a reading the rules refused is kept anyway, with its gap.
- `deviceReceiptReading` turns reading on the phone off, and every receipt then goes to the server.
- A new version of the package is pinned only after `scripts/receipt-rules/hermes-check.mjs` passes. Run against the dev app with the receipt scan screen open, it reads the package's corpus under the app's Hermes and in Node. It fails when a reading differs between the two, or an accepted reading departs from its receipt. Installing needs `NODE_AUTH_TOKEN` (`docs/development.md`).
- A scan is at most four pages (`MAX_PHOTOS`), the most the API reads as photos: Android's scanner stops there. iOS's takes no limit, so a longer scan is read from its text, and one the phone cannot read is not sent in part.
- With the account's yes and a connection, a scan of up to four pages sends photos (`createReceiptParse { photos }`). The answer is the account row's `receiptPhotoReadingConsent`, recorded online through `recordConsent` for every device, so the server refuses a photo the account has not agreed to: the upload `FORBIDDEN`, after which the scan reads the account again and uses the text.
- `TextRecognition.preparePhotos({ keepPages })` prepares the photos first, and `recognizeAndDelete` then reads the text from the same pages. The native side runs calls in order, so the pages are never deleted under the preparation. The photos go up together, within one time limit, only once the text is read and the phone could not read the receipt: their masks come from the text.
- `receiptPhotoMasks` covers what the phone read as personal: the payment block as a full-width band along its rows from its first payment row after an item to the receipt's end, its date rows left open, and above it each row redaction drops or masks, an email, and a phone below the header, line by line. `TextRecognition.maskPhotos` paints them into the prepared JPEG (a build without it sends the photos as they are). A parse sends `hasMaskedPhotos: true` only when every photo was masked, and with no payment block read nothing is masked: the API lets only a marked photo reach a hosted model.
- The redacted text stays beside the photos as the fallback: offline, a failed upload, or a photo parse that reads nothing. The draft records which one a parse read (`serverParse.via`).
- `assembleReceiptRows` rebuilds the printed rows from the recognised lines' geometry. A tilted page is read along its slope. A level page is read by height, with its price column moved back by the offset at least three of its prices agree on: ML Kit can read every price a fraction of a row above or below its name. The offset is looked for within half a row of what the page's tilt predicts, because on evenly spaced rows a column a whole row away agrees as well. Two lines that share 30% of the page's width are two rows there however level they look, since a fold makes recognition box a line several times its text's height.
- The phone's text is scored stage by stage against the corpus answer key by `scripts/receipt-corpus/text-fidelity.mjs`: Vision's from `ocr-variants.mjs`, and ML Kit's laid out by `mlkit-root.mjs` from a device run and the API's receipt corpus. A recognition or assembly change ships only if no item is lost there.

**Receipt check-in.** A confirmed receipt is recorded by one check-in, sent as `createReceiptCheckIn` requests of at most 50 lines that each name its id (`useReceiptCheckIn`), never by a write per line.

- Its ids are minted once and kept in the draft (`receiptDraftStore.checkIn`): the check-in's own, and each line's purchase, stack and typed item. A retry, a restart and a replay send the same ids, so nothing is recorded twice.
- Each request is one pending write, `createReceiptCheckInWrite` (the feature's `offline/localWrites.ts`), over everything its lines show: the stacks they mint, the list lines they tick and a store new to the household. It shows before the call fires, applies again over newer server rows, and goes whole if it is refused.
- `offline/receiptCheckIn.ts` settles the saved receipt from the answer. `settleReceiptCheckIn` marks each line landed or refused, and a refused line stays on the receipt to send again.
- Queued, it settles through `reconcileReceiptCheckInReplay`, which also moves a merged stack's queued writes to the stack that survives. One an earlier send already recorded settles its lines as added (`settleConvergedReceiptCheckIn`). Refused for good, its rows go with the write and `refuseReceiptCheckIn` hands every line back to the receipt, whose review is the retry, so the write is `recoverable: false`.
- Every line states its amount through `resolveIntakeDraft`, as every intake route does. A line whose receipt prints no amount leaves `stockAmount` out where the API holds one: the list line in a unit it ticks (what the tick recorded, else what the line plans), or the earlier purchase it fills. The total is kept and no price per unit is observed. A line that still lacks its product, unit or amount is held back and named on the review. A price is not required: a line whose price went unread is sent with no `totalPaid`, so its purchase and stack keep an unknown cost and no price is observed (C1). A refused line stays on the saved receipt with its cause, and Add sends only the lines not yet recorded.
- A line can be the receipt for an earlier purchase, picked by the user and never inferred. The line sheet offers the user's own purchases of the line's product that stocked this pantry in the 14 days before the receipt's day (`useEarlierPurchases`), beside "A new purchase", the default. Only the buyer may attach a receipt, so another member's purchases are not offered. A picked line goes as `existingPurchase { id, version }` with `shouldAddToPantry: false`: it fills in that purchase's price, store and day, and adds no stock, no second purchase and no list tick (C2). The API answers that purchase's id, which differs from the line's own `purchaseId`.
- Worked examples, by line:
  - **Resolved:** the API is sure of the product and the receipt states the amount, so the line goes in with nothing typed.
  - **Ambiguous:** a bare count against a counted list line ("2" against 12 eggs) asks for the amount, opening on the list line's.
  - **Unpriced:** it goes in with its cost unknown, never zero.
  - **Reconciled:** the receipt for milk already moved to the pantry fills in that purchase, and the pantry still holds what it held.
  - **Partially refused:** the accepted lines stay recorded, and the refused one keeps the user's edits for the next Add.

Four rules keep parallel work apart:

- **A public hook ships with its first production consumer.**
  `check:dead-modules` rejects one added "for later", and review an unread
  member (`.claude/rules/react.md`), so the work that consumes a hook creates
  it.
- **New GraphQL operations live in the owning feature's folder,** not the shared
  `src/graphql/operations/item/item.graphql`.
- **The tracked generated files are regenerated after a rebase, never
  hand-merged:** `schema.graphql` and `src/replica/releasedTables/<version>.json`.
  One session pulls the schema at a time, and commits it on its own.
- **Append-only shared files** (`registry.ts`, `registry.static.ts`,
  `src/i18n/localeTypes.ts`, `useAppNavigation.ts`) take one-line or one-block additions in their
  own sections. A textual conflict there keeps both sides.

---

## Navigation

React Navigation 8, static API. `RootNavigator.tsx` defines the top-level
groups: `Auth`, `Verification`, `Onboarding`, `BiometricSetup`, `DeviceUpload`,
`MainApp`, and `DeepLinks`.

Inside `MainApp`, `HomeTabs` is a bottom tab navigator built from `TAB_FEATURES`
(the registry, sorted by `order`) with a custom `FloatingTabBar`. Each tab hosts
a per-feature native stack: `TodayStack`, `PantryStack`, `ShoppingListStack`,
`RecipeStack`, `MealPlanStack`.

Three structural decisions worth knowing:

- **Detail screens are root-level siblings of `HomeTabs`, not nested inside tab
  stacks.** This keeps the floating tab bar structurally off detail screens and
  avoids a stuck-hidden race.
- **A language change starts the screens afresh, where they were**
  (`ScreensInLanguage` in `RootNavigator.tsx`). Dates and unit names are worded
  by plain functions that read the language, and the React Compiler keeps what
  they returned until an argument changes, so a mounted screen would go on
  showing the old language. iOS relaunches the app itself; Android keeps it
  running. The container is replaced and started from the state the old one
  held, and `navigationRef` carries over only the listeners added before the
  first container mounted. While a form holds input not yet saved
  (`useUnsavedInput`, which `FormScreen` and `useSheetUnsavedInput` report to),
  the screens stay until it is saved or dropped.
- **Navigators default to `inactiveBehavior: 'pause'`, except `HomeTabs` and the
  root `Home` screen, which use `'none'`.** `'pause'` (React 19 `Activity`)
  destroys every layout effect in a hidden subtree and re-runs them
  synchronously on resume — for a tab subtree of four FlashLists plus every
  mounted cell's animations, that's a multi-second JS freeze. `Home` needs it
  too because native-stack only treats the screen directly under the focused
  one as active, so a deep push (`Home > Profile > HomeManagement >
HomeDetail`) pauses the tabs from the second push down.

  **The trade is not idle memory — it's one resume freeze against continuous
  background work.** `'none'` keeps the blurred subtree mounted and
  subscribed: every Apollo `useQuery` in the hidden tabs keeps watching the
  cache and re-renders on any write touching its fields; subscriptions,
  `AppState`/`NetInfo` listeners and polling intervals keep firing; Reanimated
  and gesture effects keep running on every commit. Right for the four
  tabs it was judged on; the app has five now, and five haven't been measured.
  Wrong almost everywhere else — every other navigator stays on `'pause'`, and
  a heavy subscription on a tab should prompt a measurement.
  `satisfies` in `HomeTabs.tsx` and `RootNavigator.tsx` keeps each `'none'`, and
  the `inactiveBehaviorOutsideHome` restricted-syntax entry keeps them the only
  two.

  **A secondary consumer of another tab's query must stand its watcher down
  while blurred.** `'none'` does not make watchers free: a live watcher on
  another tab's query re-renders the hidden tab on every write there, and a
  consumer keyed by that data calls its API from a hidden tab (no hook needs
  this today). So it passes
  `{ skip: !isFocused, fetchPolicy: 'cache-first' }` driven by
  `useFocusEffect`. `cache-first` is load-bearing: Apollo resets a re-enabled
  query to its initial policy, so `skip` alone costs a `cache-and-network`
  round-trip per focus. `usePreservedValue` holds the last result across
  the skip, so nothing downstream moves while blurred.

---

## The UI layer

### React Compiler

`babel-plugin-react-compiler` handles memoization. Consequences:

- **`useMemo`, `useCallback` and `React.memo` are an escape hatch.** The
  compiler memoizes, and `React.memo` on list cells is redundant: FlashList
  v2's `ViewHolder` already does reference equality on `item`. React's docs
  keep `useMemo` and `useCallback` for control over what is memoized, such as
  a value an effect depends on
  ([React Compiler](https://react.dev/learn/react-compiler/introduction#what-should-i-do-about-usememo-usecallback-and-reactmemo)).
  The lint ban (`no-restricted-imports` and `no-restricted-properties`) has
  no exception in code: lifting it for a case `.claude/rules/react.md` names
  is a config change, the user's decision. A bailout `check-compiler-bailouts` reports is a regression to fix,
  not a licence to memoize. A stable reference for a **dependency array** is
  a function hoisted to module scope that takes what it needs as arguments.
- **Two `try` shapes bail the compiler out of the whole function** (silently
  losing all its auto-memoization): a **finalizer** (`finally` with or without
  `catch`, and a catch-less `try`), and a **value block inside the `try` body**
  (`?.`, `??`, `&&`, `||`, or a ternary). A `try/catch` whose body is plain
  statements compiles fine — move the conditional part out of the `try`.
  Probe: `__tests__/architecture/compilerTryShapes.library.test.ts`.
  For `finally` cases use the shared helpers in `src/utils/finallyHelpers.ts`;
  `node scripts/check-compiler-bailouts.mjs` is the backstop that actually
  compiles every file.
- **Never read or write `ref.current` during render.** Use the adjusting-state-
  during-render pattern instead.

### The screen scaffold and the sheet shell

Chrome is composed once, not per screen.

- **`Screen`** (`src/components/templates/Screen.tsx`) is a screen's frame:
  `header` (`standard | tab | collapsing | none`, with title, actions, back,
  close, and the offline pill), `scroll` (`none | scroll | list`),
  `gutter`, `refresh` and `state`. It never applies the top inset — the
  navigator does that; a bare `<SafeAreaView>` with no `edges` insets all
  four sides and is how a double inset usually happens. `scroll: 'list'` supplies the
  container only: a pull-to-refresh control has to reach the FlashList itself,
  never the scaffold, or RNGH cannot route the scroll gesture into it.
- **`Sheet`** (`src/components/templates/Sheet.tsx`) is a bottom sheet's shell:
  `view | form | action | list`; `list` hands a scrollable that fills the sheet
  to the modal, since `BottomSheetView` cannot bound one. `form` brings the keyboard offset. In every
  mode `ThemedTextInput` resolves to the kit's `SheetTextInput` rather than
  RN's, which would leave the sheet blind to the keyboard, by asking gorhom
  whether it renders in a sheet. `ONE_DOOR_POLICIES` in `eslint/boundaries.js` hold the shell and the one input.
- **`FormScreen`** is a full-screen form — a screen with a form's chrome. It is
  not a sheet and does not share a mechanism with one.

### Typography roles

Text is set by a named ROLE, never by a size and a weight. The eleven roles live
in `src/theme/foundations/type.ts` (`display`, `title`, `subheading`, `heading`,
`body`, `bodyStrong`, `caption`, `label`, `footnote`, `footnoteStrong`, `error`) and each carries size, weight,
leading and tracking together — and only those. **Colour is `tone`'s job**, so
`role="error"` pairs with `tone="error"`; a role that carried a colour would
decide it in a place the caller cannot see.

`<Text role="caption">`, never `<Text size="sm">`. An element that cannot take
the prop — a `TextInput`, a shared style module — spreads
`...theme.type.<role>`. `size`, `weight` and `lineHeight` remain on `Text` as
kit-only escape hatches; outside `src/components/**` they are a second
definition of a role that already exists.

### Unistyles 3

`StyleSheet.create(theme => …)` pushes theme changes straight to native through
the C++ ShadowTree — no React re-render. That only holds if theme reads happen
inside the factory:

- Use `StyleSheet.create(theme => …)` for RN primitives, and
  `const variantStyles = styles.useVariants({ … })` for runtime flags.
- Use `withUnistyles(Component)` for third-party components taking
  theme-derived props — but **never** on `Pressable`/`TouchableX`, where the
  wrapper drops `StyleSheet.create` proxies inside function-style `style`
  callbacks.
- Use `useUnistyles()` only for runtime metadata (`rt.colorScheme`,
  `rt.themeName`, `rt.insets`), not for reading `theme.*`.
- Shared themed wrappers live in `src/components/atoms/themedComponents.tsx`.

Unistyles runs through its Metro integration (`withUnistylesConfig`, outermost
in `metro.config.js`), which has no Babel pass: a StyleSheet records what it
reads at runtime, and React Native components are swapped inside `node_modules`
too. Changing that config needs a Metro restart with `--reset-cache`.

### Lists

**FlashList v2** for anything that can grow. Plain `ScrollView` is for static, bounded content (settings, forms).
Never `.map()` an unbounded list inside a `ScrollView`.

FlashList v2 takes no `estimatedItemSize`. List
`data` must never come through `useDeferredValue` / `startTransition` —
[`flashlist-layout-index-race.md`](flashlist-layout-index-race.md). How the two
big lists are fed and what an append costs:
[`flashlist-performance-analysis.md`](flashlist-performance-analysis.md).

### Bottom sheets

Always `BottomSheetModal` (never `BottomSheet`) via the `useStandardBottomSheet`
hook, driven by a `visible` boolean rather than imperative `present()`/
`dismiss()`. The app has a global backdrop system
(`OverlayBackdropProvider` + `GlobalBackdrop`); inline `BottomSheet` backdrops
conflict with it. How a sheet claims and releases it:
[`ui-layer.md` § Bottom sheets](ui-layer.md#bottom-sheets). The two
verified gorhom mechanics behind the sheet rules — why a scrollable must never
sit inside `BottomSheetView`, and why sheet inputs must resolve to
`SheetTextInput` — are in [`ui-layer.md`](ui-layer.md), at the rules they
shape.

### Theming and design tokens

`src/theme/` holds foundations (colors, typography, spacing, radii, shadows,
sizes, breakpoints, zIndex, motion durations, the palette derivation and the
appearance options), theme composition, and the appearance system —
light/dark/system, brand color, density, font scale, and high contrast (on
while the app's switch is on or the phone asks for more contrast), all derived
at runtime (`foundations/derivePalette.ts`, `applyAppearance.ts`).
`foundations/` is core and has no React Native in it; the rest of `src/theme/`
is the Unistyles runtime.

### Internationalization

`src/i18n/locales/` — `en`, `es`, `it`, `sq`, kept in lockstep. `npm run
i18n:check` (also a pre-commit hook) fails on drift between locale files.

---

## Code conventions

### Type-level gates

Two projects own the tree — `tsconfig.json` (the app and its tests) and
`e2e/tsconfig.json`, apart because Detox's globals clash with Jest's — and
`npm run typecheck` runs both, plus `tsconfig.core.json`. The tests stay in the
app's project: a project of their own holds a second copy of `src`, and ESLint's
single-run mode builds one Program per `tsconfig.json` with nothing shared
(typescript-eslint#13109), which ran CI's lint out of heap.
ESLint reaches them through `parserOptions.projectService`, which resolves
each file against the project that owns it rather than a named one. With
`projectService` and no `allowDefaultProject`, a file no tsconfig claims is a
parse error, and a typed `@typescript-eslint` rule on a file with no program
throws, so neither passes as clean. `e2e/` has its own tsconfig for that
reason.

`@typescript-eslint/no-unnecessary-condition` runs on all of `src/**`, with no
exclusions. It earns its place on one shape nothing else catches: a METHOD read
without calling it. TypeScript's own
TS2774 is emitted only from an `if` condition, a ternary condition and the left
operand of `&&`/`||`, and `!fn` types as `boolean`, which has no call signatures
— so `!Environment.isProduction` is always `false`, and a gate written that way
switches its branch off in every build while typecheck, lint and the full suite
stay green.

Most findings the rule raises are `?.` and null guards on data that codegen types
as non-nullable and the server does not guarantee. Deleting such a guard to
satisfy the rule trades a lint finding for a runtime crash, so the fix is a dead
branch deleted or the over-promising type widened where it is DECLARED — never a
cast at the call site, and never an exclusion.

Two shapes cover it. Where a library's declared type is narrower than its runtime
(`ApolloClient.mutate` under `errorPolicy: 'none'` types `data` as present, while
`QueryManager` resolves `{ data: undefined }` for a `{"data": null}` response),
annotate the receiving variable with the honest shape — `const response: { data?:
T } = await client.mutate(…)`. Annotating a DESTRUCTURED binding instead does not
work: control-flow analysis narrows the union straight back from the initializer.
Where a closed codegen enum is dispatched on, a trailing `!== LastMember` guard
reads as dead; a `switch` with a `default` keeps the unknown-subtype path without
a condition the types can call unnecessary.

`noUncheckedIndexedAccess` makes `arr[0]`, `record[key]` and a regex capture
group read as `T | undefined`, so a guard on one is necessary rather than noise.
A lookup table annotated `Record<string, …>` erases its key set and makes every
read optional; keyed by its real key type (the codegen enum, or the type the
keys come from), a literal-key read is defined and a missing or misspelled key
is a compile error. `sous-chef/no-unchecked-domain-literal` reports a table
whose keys are one generated enum's values while it is keyed by `string`.

### Comments

A comment that narrates a fix outlives the fix and then lies: it describes a
bug, or a design, that the code beneath it does not have. Present tense keeps
it checkable against the code it sits on; what changed and when belongs in
git and the PR. A test still names the defect its case pins, stated as the
behaviour it asserts: "a chip sizes to the row, not its label". `no-warning-comments` catches the narrating vocabulary and
`sous-chef/no-dated-comment` catches the date a change-log entry carries. Both
cover `src/**`, `__tests__/**` and `e2e/**`; `scripts/`, the root config files
and `.graphql` stay outside, because plain-substring matching has a false
positive in each.

A doc block describes the declaration directly beneath it. Blocks drift onto a
different declaration when code is inserted or reordered — sometimes hundreds
of lines from what they describe — and "the function above/below" goes stale
the same way, which `{@link other}` does not.

---

## Directory map

```
src/
├── apollo/          Client, cache, links, offline queue, cache persistence
├── app/             The mobile host's composition root
├── assets/          Bundled images and fonts
├── bootstrap/       What every host runs to start the core
├── components/      Shared UI in four TIERS: atoms · molecules · organisms ·
│                    templates, plus providers and performance. A component's
│                    tier follows from what it renders
├── config/          Env, app config (the fork-point) and feature flags
├── constants/
├── context/         App-level React context
├── domain/          Domain logic SEVERAL features share — neither kit nor one
│                    feature's internals; admission is by consumer count
├── entities/        The reads, cache writers, write descriptors and documents of
│                    an entity several features write or read; imports no feature
├── features/        The fourteen feature modules (see above), registry.ts for
│                    navigation and registry.static.ts for the app shell
├── graphql/         Shared operations, generated schema + types
├── hooks/           Shared hooks ONLY — what more than one feature uses:
│                    apollo, offline, ui, search, auth, performance,
│                    navigation, autocomplete, subscriptions, …
├── i18n/            i18next config + locale JSON
├── native/          Native module bindings, the storage adapters, React
│                    Native ambient types
├── platform/        Ports the core reaches the device through (§ Layers)
├── navigation/      RootNavigator, stacks, layouts
├── replica/         The device's rows: SQLite tables, pending writes, reads
├── screens/         SplashScreen and NotFoundScreen only
├── services/        Push, subscriptions, telemetry, haptics, permissions,
│                    performance, alerts, errors, toasts
├── store/           Zustand store, slices, reset manager
├── styles/
├── theme/           Design tokens, themes, appearance system
├── types/
└── utils/
```

Supporting directories at the repo root: `__tests__/` (integration tests and
shared helpers), `__mocks__/`, `e2e/` (Detox), `scripts/` (build, codegen,
tagging), `infra/`, `docs/`.

---

## See also

- [`development.md`](development.md) — setup, commands, build variants, testing
- [`apollo-client-patterns.md`](apollo-client-patterns.md) — the Apollo deep dive
- [`local-first-architecture.md`](local-first-architecture.md) — offline queue and sync
- [`session-and-transport.md`](session-and-transport.md) — session end, token rotation, WS close codes
- [`performance-monitoring.md`](performance-monitoring.md) — instrumentation
- `CLAUDE.md` (repo root) — the rules every session needs; area rules in
  `.claude/rules/`
