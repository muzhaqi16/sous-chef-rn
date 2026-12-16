# Sous Chef RN — project instructions

React Native 0.88 (New Architecture) · React 19.3 + React Compiler · Apollo
Client 4.3 (`dataMasking` on) + GraphQL codegen · Unistyles 3 · FlashList v2 ·
React Navigation 8 · Zustand · i18next · MMKV. Offline-first: writes land on
the device's rows immediately and replay through an offline queue.

## How rules are held

- **Lint and typecheck carry most rules, and report them where you break them.**
  A hook in `.claude/hooks/` lints every `.ts`, `.tsx`, `.js`, `.mjs` or
  `.graphql` file an agent edits and hands back the findings (`.claude/` tracks
  its `rules/`, `agents/`, `hooks/` and `settings.json`; the rest stays local).
  At commit, lint-staged lints every staged file `npm run lint` covers and runs
  the tests related to staged app TypeScript; `typecheck` runs before each push
  and in CI. `docs/rules/README.md` indexes every `sous-chef/*` rule and
  `restricted-syntax.md` every `no-restricted-syntax` entry, each message naming
  the replacement. What no gate catches is a review rule (§ Area rules).
- **Loosening a gate is the user's decision.** Edits to `eslint/`,
  `eslint.config.js`, the three tsconfigs, `knip.json`, `.madgerc`,
  `commitlint.config.js`, `lint-staged.config.js`, `.husky/`, `package.json`,
  `jest.config.js`, workflows, `.github/actions/`, `scripts/check-*.mjs`,
  `scripts/lib/tooling.mjs`, `fastlane/` and `.claude/` settings and hooks are
  `ask`-gated; a command that skips git hooks (`--no-verify`, `commit -n` or
  `am -n`, `HUSKY=0`, `core.hooksPath`) is refused. Disable comments, exempted
  file sets and bulk suppressions: `docs/rules/README.md`.
- **A rule resting on a library's behaviour names its probe**: a test that runs
  the installed package, so an upgrade that changes the behaviour fails CI.
  What only a device shows is stated at the code it shapes. An exact version
  names its reason and the test that lifts it (`docs/development.md` § Pinned
  dependencies); every other dependency takes a `^` range.
- **A new rule takes the first gate that can hold it**: make the bad state
  impossible, then a type or compiler option, then an installed tool's config
  (a boundaries policy, `no-restricted-imports` or `no-restricted-syntax`, an
  installed rule's options, knip's or madge's), then a custom lint rule for a
  mechanical rule no config can express, else review: the
  `.claude/rules/<area>.md` whose `paths:` cover the code, or this file if
  every session needs it. A check script or a test that reads the source holds
  only what no lint rule can see — `docs/rules/README.md` § Which gate.
- **A test checks behaviour**, the app's or an installed library's (a probe).
  The only rule tests are the lint config's specs and the guards of data loss,
  launch, release or security. A guard stays until config, a type, a behaviour
  test or a platform setting replaces it, and is never moved to review; any
  other rule test goes once its rule has its new home (`docs/rules/README.md`
  § Kept rule tests).
- **A test is written for a behaviour, never for a bug.** A fix, one made
  along the way too, leaves the behaviour it restores covered in the test of
  the module or feature that owns it: by a case that already holds it, else a
  row or step added to the case for that behaviour, named for what the code
  does. No case, `describe` or file is built around one failure or named for
  a bug (`jest/valid-title`); a new step is seen failing with the fix undone.

## Commands

```bash
npm start / npm run ios / npm run android    # dev loop
npm run codegen      # schema + types, after any .graphql change (docs/development.md § GraphQL codegen)
npm run typecheck    # app (tests included), core AND e2e tsconfigs
npm run lint         # ESLint incl. every .graphql vs the checked-in schema; --max-warnings 0
npm test             # full suite, unfiltered (~1,170 test files)

# after a change, before pushing
npm run typecheck && npm run lint && npm test
npm run check:compiler-bailouts && npm run check:dead-modules && npm run check:import-cycles
```

Every other whole-tree gate and which hook or workflow runs it:
`docs/development.md` § Quality gates and § Git hooks.

## Working agreements

- **Parallel sessions share this checkout** — touch only your task's files; no
  `stash`, `reset --hard`, `checkout .`.
- **The API repo (`sous-chef-api`) is read-only**: read it to verify a contract,
  align the client to it, never edit it.
- **The API deploys to production before the client ships**, so a client change
  on new API behaviour needs no release-order gate; never infer production's
  state from the local API repo's tags.
- **The committed `schema.graphql` is the pinned package's print**
  (`CI=1 npm run codegen`; CI checks it). Never commit a local-API codegen or
  start the API for one. Diff it after every codegen: its doc comments record
  BEHAVIOUR, so a doc-only diff can be a contract change; `offline-classes.json`
  and the API's `docs/api/client-*.md` record the rest.
- Conventional Commits (commitlint); PR guidance in `CONTRIBUTING.md`.
- **Measurement decides what to change**: release-build numbers from a device
  (an emulator or iOS simulator runs faster than a phone), a control run first;
  `docs/performance-monitoring.md` § Measurement protocol.
- **A turn that edits code is reviewed as it stops**: a Stop hook runs
  `.claude/agents/rn-senior-code-reviewer.md` on the files the turn edited and
  hands back its findings but nits; fix each, or say why it is wrong. Run that
  agent yourself, with the request, on a change no session edited.

## Area rules

A rule for one part of the code lives in `.claude/rules/<area>.md`, which loads
when you read a file its `paths:` cover. Each rule ends with its kind: `choice`
is this project's convention, its reason in the doc its section names; `fact`
is library behaviour, with the version it was seen on and its probe, or "no
probe" where none exists yet.

| File            | Covers                                                                        |
| --------------- | ----------------------------------------------------------------------------- |
| `data-layer.md` | Apollo, the replica, fragments, local-first writes, reads and loading, resync |
| `ui.md`         | screens, sheets, rows, spacing, Unistyles, motion, gestures, lists, forms     |
| `react.md`      | React, the compiler, hooks                                                    |
| `state.md`      | stores and contexts                                                           |
| `domain.md`     | domain rules and the API contracts they encode                                |
| `navigation.md` | navigation                                                                    |
| `i18n.md`       | copy and translation                                                          |
| `session.md`    | session end and token rotation                                                |
| `testing.md`    | tests and probes                                                              |
| `platform.md`   | hosts, ports, start-up, the feature registries                                |
| `tooling.md`    | build, CI, lint config, docs                                                  |
| `argent.md`     | a tool note, no `paths:`: loads every session, holds no review rule           |

## Architecture

Storage and the API are details behind the app's own types, so swapping one
stays inside the data layer; UI libraries are used directly. New code follows
the rules below; old code moves when a change touches it. Map, folder roles and
reasoning: `docs/architecture.md`.

- **Dependencies point toward the domain**: presentation → hooks → domain ←
  data layer, where presentation may also read an entity data module's read
  hooks and a hook its feature's `offline/`. The data layer is `offline/`,
  `cache/`, `graphql/`, all of `src/entities/<entity>/` but its `domain/`,
  generated files, `src/hooks/data/`, `src/hooks/apollo/`, `src/replica/` and
  `src/apollo/`. Every `src/` file has exactly one role
  (`eslint/dependencyRoles.js`: the first role whose globs match it, `support`
  for the rest), and lint names what each role may import.
- **A type the UI reads is the app's**, written in a feature's or entity's
  `domain/` (`src/domain/` when 2+ features share it) under the app's name,
  matching the API's only where the two coincide. Generated GraphQL and row
  types stay in the data layer, which maps them.
- **A business rule is a pure function in `domain/`**.
- **Reuse before you write.** Search for the component, hook or helper that
  exists and use or generalise it. One piece of knowledge, such as a rule, a
  format or a mapping, has one home, so a second feature that needs it moves it
  into the kit, `src/domain/`, an entity or `catalog/ui/` (the shared
  grocery-item UI). Code that only looks alike is extracted at the third copy
  (the rule of three): a wrong abstraction costs more than a duplicate.
- **Where shared code lives.** The kit (`src/hooks/`, `src/components/`) holds
  only what 2+ features use, with no `#features/*` import, no `.graphql`, no
  domain-named file and no kernel module named after a feature (navigation
  stacks exempt). `src/entities/<entity>/` is an entity 2+ features write and
  imports no feature. `src/domain/` is logic 2+ features share and imports no
  feature, a type included. `src/app/` is the composition root; `src/bootstrap/`
  (core) is what every host runs to start the core.
- **A shared mechanism changes on one feature first**, and its contract is fixed
  before the rest move.
- **Two layers, by folder**: **core** is every path `tsconfig.core.json`
  includes (`scripts/lib/layers.js` reads it), runs without React Native and
  loads with nothing installed; **mobile** is every other `src/` file. Core
  imports only core and `CORE_EXTERNALS`, and the `core-portability` Jest
  project loads every core file in node. A file that mixes layers moves; the
  list grows no exception.
- **Core reaches the device only through a port** (`requirePlatform`,
  `src/platform/`), read where it is used and never while a module loads
  (`coreLoadsWithNothingInstalled.test.ts`, `installEvaluatesEagerly.test.ts`,
  `platformInstallOrder.test.ts`).
- **A capability a fork or build may switch off is a `FeatureFlag`**
  (`src/config/featureFlags.ts`), read only through `useFeatureFlag`; with it off
  its feature works as before, so it plugs in through an optional prop or a
  selector hook, never a branch inside existing code.
- **Server owns it → the replica's rows for a scope it holds, Apollo for the
  rest; else Zustand** via `#store/useAppStore`'s named hooks, never a
  whole-store subscription. A context only for what a subtree passes down.

## TypeScript & comments

- **Transport and storage types come from codegen**, never hand-written; the
  app's domain types are written in `domain/`.
- **Never hard-code an operation, `__typename`, entity, field name or error
  code**: derive it from the generated `*Document`, `schemaTypes`, `ErrorCode`
  or `TopLevelErrorCode`, in fixtures too.
- **A condition the types say cannot matter is an error**
  (`no-unnecessary-condition`, all production `src/`). **Never delete a runtime
  guard to satisfy it**: delete a dead branch, or widen the type where DECLARED
  — annotate the receiving variable with a non-union type such as
  `{ data?: T }` (a union annotation, like a destructured binding, is narrowed
  back by the assignment), or `switch` + `default` over a closed enum.
  `docs/architecture.md` § Type-level gates.
- **`noUncheckedIndexedAccess` is on**: bind and guard
  (`const [first] = xs; if (!first) return;`); `!` only in tests. A lookup
  table is keyed by its real key type (`sous-chef/no-string-keyed-lookup`).
- **Prefer inference**: delete the hand-written or `unknown` type that blocks
  it; no generic, annotation or cast at the call site. Write a type only for a
  return contract, an untyped `DocumentNode` or an empty literal. A type
  argument that loosens a check (`seedFragment<Record<string, unknown>>`) is a
  cast: give the value its real type.
- **A finding is fixed at its defect.** A rewrite that only quiets the rule
  (`Record<string, V>` → `satisfies`) is no fix; with no real fix, leave the
  code and say so.
- **A comment says only what code cannot** — a library gotcha, an invariant an
  edit would silently break. Present tense; one to three lines, no run over six;
  under half the code in a 60+ line file; no `@param` echoing the signature.
  Rationale goes in the PR or `docs/`, history in git — `docs/architecture.md`
  § Comments. A decision record keeps its own history
  (`.claude/rules/tooling.md`).
