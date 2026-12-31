# Lint rule catalog

The project's own rules, registered by `eslint/plugin/` as `sous-chef/*` and
configured in `eslint/project.js`. Every rule is `error` or `off`: `npm run
lint` passes `--max-warnings 0`, and `__tests__/lint/ruleCatalog.test.ts`
fails on a rule without a page here, a spec, or a place in the config.

No comment changes lint: `noInlineConfig` (`eslint.config.js`) makes a
disable comment silence nothing, and ESLint reports the comment itself
(`__tests__/lint/noInlineConfig.library.test.ts`). A finding is fixed at its
defect. An exemption for a set of files is an override in `eslint/project.js`.

A new rule lands with every finding it reports fixed; no suppression list is
kept.

## Which gate a new rule takes

The first that can hold it, in this order:

1. Make the bad state impossible: an API that cannot express it.
2. A type, or a TypeScript compiler option.
3. Configuration of a tool already installed: a boundaries policy on resolved
   paths, with `specifiers`; an option of a core ESLint rule
   (`no-restricted-imports`, or `no-restricted-syntax`, indexed in
   [`restricted-syntax.md`](restricted-syntax.md)) or of an installed plugin's
   rule; knip's or madge's config; the checked tool's own config.
4. A custom lint rule (`sous-chef/*`, in `eslint/plugin/rules/`) for a
   mechanical rule no configuration can express, with a RuleTester spec, a
   page here and a row in the table below.
5. Review: what none of them can express is written in the
   `.claude/rules/<area>.md` whose `paths:` cover the code, and in `CLAUDE.md`
   only if every session needs it. `.claude/rules/`, `hooks/` and
   `settings.json` are tracked, so every clone gets the same rules.

- Every doc states only the current state (`.claude/rules/tooling.md`).

A check script or a test that reads the source holds only what no lint rule
can see: a property of the whole tree, or a file outside lint's reach.
Removing or loosening a gate needs a yes that names it.

A test checks behaviour, the app's or an installed library's (a probe). Two
kinds of rule test stay:

- the specs over the lint config itself: RuleTester specs, each
  `no-restricted-syntax` entry's fixtures, `ruleCatalog` and the two
  `*AreNotDropped` guards. They read config and docs, not `src/`;
- a test guarding data loss, launch, release or security. It stays until
  config, a type, a behaviour test or a platform setting replaces it, and is
  never moved to review.

Any other rule test is removed once its rule has its new home.

| Rule                                                                                      | Enforces                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`sous-chef/no-schema-enum-cast`](no-schema-enum-cast.md)                                 | No casts to a generated schema enum.                                                                                                                                                 |
| [`sous-chef/copy-from-own-namespace`](copy-from-own-namespace.md)                         | A feature reads its own copy and the shared copy, never another feature's.                                                                                                           |
| [`sous-chef/no-module-level-t`](no-module-level-t.md)                                     | A file that renders translates with the hook's t, not the module-level one.                                                                                                          |
| [`sous-chef/no-dated-comment`](no-dated-comment.md)                                       | A comment describes the code as it is, so it carries no date.                                                                                                                        |
| [`sous-chef/no-operation-name-literal`](no-operation-name-literal.md)                     | An operation name comes from its generated document, not a string.                                                                                                                   |
| [`sous-chef/no-unchecked-domain-literal`](no-unchecked-domain-literal.md)                 | A schema enum value or typename is compared and keyed through an operand typed with its values.                                                                                      |
| [`sous-chef/no-error-message-branching`](no-error-message-branching.md)                   | An error is classified by its code, never by its message text.                                                                                                                       |
| [`sous-chef/no-rendered-server-message`](no-rendered-server-message.md)                   | A server error's `message`, or other copy the server writes, never reaches the screen.                                                                                               |
| [`sous-chef/testid-from-registry`](testid-from-registry.md)                               | A testID comes from its registry; e2e selects by it, never by fixed copy or a screen point.                                                                                          |
| [`sous-chef/no-raw-color`](no-raw-color.md)                                               | A colour is a theme token, never a hex, rgb() or named literal.                                                                                                                      |
| [`sous-chef/no-raw-spacing`](no-raw-spacing.md)                                           | Padding, margin and gap are spacing tokens, never a non-zero number.                                                                                                                 |
| [`sous-chef/text-needs-role`](text-needs-role.md)                                         | A `<Text>` outside the kit names its role; error copy is `role="error"` + `tone="error"`.                                                                                            |
| [`sous-chef/quantity-through-formatter`](quantity-through-formatter.md)                   | A quantity reaches the screen through formatQuantityForDisplay, never as a raw number.                                                                                               |
| [`sous-chef/no-rendered-enum`](no-rendered-enum.md)                                       | A schema enum value reaches the screen through a translation table, never raw or string-munged.                                                                                      |
| [`sous-chef/no-t-default-value`](no-t-default-value.md)                                   | A translation call carries no inline fallback copy: the key resolves in every locale.                                                                                                |
| [`sous-chef/no-prose-literal`](no-prose-literal.md)                                       | Copy handed to the UI through a variable, property, setter or return is translated.                                                                                                  |
| [`sous-chef/no-string-keyed-lookup`](no-string-keyed-lookup.md)                           | A closed lookup table is keyed by the real key type, never by string.                                                                                                                |
| [`sous-chef/no-number-noun-concat`](no-number-noun-concat.md)                             | A count and its noun are one translated sentence, never a number joined to a string.                                                                                                 |
| [`sous-chef/queueable-write-is-local-first`](queueable-write-is-local-first.md)           | A write the offline queue can take writes the device's rows first and says so.                                                                                                       |
| [`sous-chef/resolved-failure-is-read`](resolved-failure-is-read.md)                       | A send caught with `try` / `.catch` reads the failure its result resolves with.                                                                                                      |
| [`sous-chef/local-write-is-deterministic`](local-write-is-deterministic.md)               | A row mutator's `apply` reads only its write and the rows it edits.                                                                                                                  |
| [`sous-chef/recycling-list-host-is-bounded`](recycling-list-host-is-bounded.md)           | A recycling list is bounded by the view that hosts it.                                                                                                                               |
| [`sous-chef/hook-returns-no-library-type`](hook-returns-no-library-type.md)               | A feature hook hands a screen no library type.                                                                                                                                       |
| [`sous-chef/flashlist-declares-scroll-component`](flashlist-declares-scroll-component.md) | Every FlashList declares which scroll component it renders through.                                                                                                                  |
| [`sous-chef/no-scrollable-in-bottom-sheet-view`](no-scrollable-in-bottom-sheet-view.md)   | A scrollable is never nested inside a BottomSheetView.                                                                                                                               |
| [`sous-chef/rngh-refresh-control-matches-host`](rngh-refresh-control-matches-host.md)     | A pull-to-refresh control matches its scrollable host.                                                                                                                               |
| [`sous-chef/on-fill-text-uses-its-token`](on-fill-text-uses-its-token.md)                 | Text on a fill reads that fill's own `on*` token.                                                                                                                                    |
| [`sous-chef/use-variants-return-is-read`](use-variants-return-is-read.md)                 | Variants are read from the styles `useVariants` returns, never from the sheet.                                                                                                       |
| [`sous-chef/shared-value-is-read-with-get`](shared-value-is-read-with-get.md)             | A shared value is read with `.get()`, never `.value`.                                                                                                                                |
| [`sous-chef/selects-key-field-directly`](selects-key-field-directly.md)                   | A selection that spreads a fragment on a type with an `id` selects `id` itself.                                                                                                      |
| [`sous-chef/network-read-selects-version`](network-read-selects-version.md)               | A selection on a type with a server `version` that reaches the network selects `version`.                                                                                            |
| [`sous-chef/domain-imports`](domain-imports.md)                                           | A domain module imports only domain and pure helpers, and no framework, storage or transport library.                                                                                |
| [`sous-chef/presentation-imports`](presentation-imports.md)                               | A component or screen imports no storage, transport or generated module.                                                                                                             |
| [`sous-chef/view-model-imports`](view-model-imports.md)                                   | A hook reads held rows through a data module, never the replica, Drizzle, a row type or an entity's internals.                                                                       |
| [`sous-chef/support-imports`](support-imports.md)                                         | Support code (utils, types, constants, context, navigation, config, i18n, styles, theme) imports no storage, transport or generated module.                                          |
| [`sous-chef/phone-folder-needs-phone`](phone-folder-needs-phone.md)                       | A `.ts` file in a feature's `screens/`, `components/` or `ui/` needs something of the phone.                                                                                         |
| [`sous-chef/exposes-no-generated-type`](exposes-no-generated-type.md)                     | A component's props and what a component's module, a hook or a data module exports carry no generated type.                                                                          |
| [`sous-chef/no-version-outside-data`](no-version-outside-data.md)                         | A component or hook never reads or passes the version lock; the data layer holds it.                                                                                                 |
| [`sous-chef/store-access`](store-access.md)                                               | State is read through a named store hook or accessor; Zustand, `useAppStore` and a store's `getState`/`setState`/`subscribe` stay inside the store folders.                          |
| [`sous-chef/test-fakes-edges`](test-fakes-edges.md)                                       | Outside the data layer a test fakes only the device and network: never Apollo, the replica, a row type or a fixture.                                                                 |
| [`sous-chef/test-mocks-only-edges`](test-mocks-only-edges.md)                             | Outside the data layer a test fakes only an edge (the network, the clock, native modules, platform ports, the device locale), never another module of the app, nor React Navigation. |

A ban that is one esquery selector and nothing else is an entry of the stock
`no-restricted-syntax` rule instead of a rule of its own — the catalog of those
is [`restricted-syntax.md`](restricted-syntax.md).

## Kept rule tests

A test that reads structure rather than running behaviour stays only when it
is listed here (§ Which gate). Each kept file opens with a one-line header that
points to this table. A row goes when its replacement lands.

**Lint-config specs.** They read the lint config and these docs, not `src/`.

| Test                                                                                                                                  | Guards                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `__tests__/lint/ruleCatalog.test.ts`                                                                                                  | Every `sous-chef/*` rule has a page here, a spec and a place in the config.                                        |
| `__tests__/lint/restrictedImportsAreNotDropped.test.ts`, `restrictedSyntaxAreNotDropped.test.ts`                                      | An override that sets a shorter `no-restricted-imports` or `no-restricted-syntax` list drops no entry by omission. |
| `__tests__/lint/restrictedSyntaxEntries.test.ts`                                                                                      | Each `no-restricted-syntax` entry catches the code it names; a new entry adds one.                                 |
| `__tests__/lint/rules/`, `__tests__/lint/typedRules/` (run by `typedRules.test.ts`)                                                   | Each `sous-chef/*` rule's RuleTester spec, which `ruleCatalog` requires.                                           |
| `__tests__/lint/boundaryPolicies.test.ts`, `dependencyRulePolicies.test.ts`, `layerPolicies.test.ts`, `graphqlOperationRules.test.ts` | What each boundaries policy and GraphQL rule blocks, through the config that ships.                                |
| `__tests__/lint/toolchainFollowsReactNative.test.ts`                                                                                  | The ESLint preset is on `react-native`'s major and minor: the preset declares no peer on it.                       |

**Data loss, launch, release and security.** Each stays until its
replacement lands, and is never moved to review.

| Test                                                                  | Kind      | Guards                                                                                                                                                                                          | Replaced by                                                                                                                                                                                              |
| --------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__tests__/apollo/cacheSchemaVersion.test.ts`                         | data loss | A type-policy change or a new API contract that makes an old cache or queue unsafe bumps `CURRENT_CACHE_VERSION` or `QUEUE_FORMAT`.                                                             | Nothing yet: a restore test sees only the shapes its fixture holds, and a server redefinition moves no client file; the hash and the reviewed schema package make each a decision.                       |
| `__tests__/apollo/optimisticEntityCompleteness.test.ts`               | data loss | A row write's answer states each partly held row whole at its roots, or names it by key.                                                                                                        | For partly held rows, nothing yet: they land only over a row the write's own `apply` minted, which a generic run cannot make. Every other row: `src/replica/__tests__/rowWriteAnswersLandWhole.test.ts`. |
| `__tests__/apollo/createRefusalsArePresented.test.ts`                 | data loss | A caller of a create shows the refusal its settle hands back.                                                                                                                                   | Nothing yet: a behaviour case holds only the callers it drives, and this finds every caller of the create. The hook presenting the refusal itself would make the bad state impossible.                   |
| `__tests__/forms/crossFieldRulesAreRerun.test.ts`                     | data loss | A cross-field rule is re-run by the form that resolves it (`trigger` or `deps`), and the fields it reads live in the form.                                                                      | Nothing yet: a behaviour case holds only the forms it drives, and this finds every cross-field rule's form. Every message on screen: each form's test, `each entry the schema refuses`.                  |
| `__tests__/graphql/cacheTierSelectsNoRowFields.test.ts`               | data loss | A document Apollo caches selects no column of a row the device holds.                                                                                                                           | Nothing yet: which instance is held is the feed's choice, told only by the reach roots this reads; a behaviour case covers only the screen it drives.                                                    |
| `src/apollo/deviceUpload/__tests__/detailsAreSentOrExplained.test.ts` | data loss | Each detail of a row made without an account changes what the upload sends, or is named in `leavesOut` with its reason.                                                                         | Nothing yet: a type can demand that a detail is named, not that a mapper reads it, and a behaviour case holds only the details it states.                                                                |
| `__tests__/graphql/documentLimits.test.ts`                            | launch    | Every document fits the limits the server refuses a request for.                                                                                                                                | The server's own validation, once `@muzhaqi16/api-schema` ships its limits (4.10.9 ships none).                                                                                                          |
| `__tests__/architecture/feedDocumentLimits.test.ts`                   | launch    | The feed's documents fit the same limits.                                                                                                                                                       | The same.                                                                                                                                                                                                |
| `__tests__/architecture/platformInstallOrder.test.ts`                 | launch    | What `index.js` loads before the native install can load before it.                                                                                                                             | Nothing yet: no config follows what `index.js` loads before the install, and a hand list misses a new import there.                                                                                      |
| `__tests__/backupRules.test.ts`                                       | security  | Android's backup rules include only the display store's MMKV file.                                                                                                                              | Nothing yet: Android reads the rules, not the app, and no tool checks them against the app's file.                                                                                                       |
| `__tests__/privacyManifest.test.ts`                                   | release   | The privacy manifest declares exactly what the app collects.                                                                                                                                    | A platform check, if one exists.                                                                                                                                                                         |
| `__tests__/scripts/launchArgAuthGate.test.ts`                         | security  | `check-launch-arg-auth.mjs` refuses a distributable build that accepts an injected session.                                                                                                     | Nothing yet: it is the spec of a kept check script.                                                                                                                                                      |
| `__tests__/scripts/releaseIsHeldToProduction.test.ts`                 | release   | A store build waits on `release-check`, and a failed check stops it.                                                                                                                            | Nothing yet: no environment rule or ruleset makes a tag build's job wait on another job.                                                                                                                 |
| `__tests__/scripts/storeBundleNeedsAStoreTag.test.ts`                 | release   | A store build carries a store tag.                                                                                                                                                              | Nothing yet: a deployment tag rule is an fnmatch glob, which cannot refuse a suffixed tag (`prod-v1.2.3-rc1`).                                                                                           |
| `__tests__/scripts/playUploadsAreGuarded.test.ts`                     | release   | Only a merge to main or a prod Play dispatch on main asks Play for a version code, and those runs queue; an upload waits on that code; no Fastlane call writes listing text or hides a refusal. | Nothing yet: the `play-internal` environment admits only main, but no setting sees which run on main uploads or what Fastlane sends.                                                                     |

## Check scripts

Each holds what no lint rule, type or test can see (§ Which gate):

| Script                                | Runs over                          | Why a script                                                                                  | Where it runs                                     |
| ------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `scripts/check-compiler-bailouts.mjs` | the compiler                       | A bailout appears only after the Babel plugins rewrite the source.                            | `npm run check:compiler-bailouts`, PR checks      |
| `scripts/check-bundled-secrets.mjs`   | the built bundle                   | A credential is judged in the artifact a holder can read.                                     | Android and iOS builds; PR checks (`--self-test`) |
| `scripts/check-launch-arg-auth.mjs`   | the built environment and signing  | A distributable build must not accept an injected session.                                    | pre-commit; Android and iOS builds; PR checks     |
| `scripts/check-build-provenance.mjs`  | the built environment              | Metro rewrites the build identity after configuration.                                        | Android and iOS builds                            |
| `scripts/check-startup-origin.mjs`    | Metro's output                     | Metro hoists requires above statements, so source order proves nothing.                       | pre-commit, PR checks                             |
| `scripts/check-version-sync.mjs`      | native project files               | The running build reports the native version, which no JS check sees.                         | pre-commit, PR checks                             |
| `scripts/check-i18n.mjs`              | the merged locale trees            | Parity holds over core plus every feature's copy, which no one file holds.                    | `npm run i18n:check`, pre-commit, PR checks       |
| `scripts/find-stale-cache-fields.mjs` | the documents against the schema   | A mutation's answer must cover what the queries read on each entity.                          | PR checks (`--check`)                             |
| `scripts/check-subscription-echo.mjs` | the live local API                 | Echo suppression is the server's behaviour; only the wire shows it.                           | `npm run check:echo`, by hand                     |
| `npm run codegen:schema -- --check`   | the pinned `@muzhaqi16/api-schema` | The committed schema is codegen's output; only running codegen shows it drifted from its pin. | PR checks (with `git diff --exit-code`)           |

## Import bans

- A ban by role or layer (what a folder may import) is a boundaries policy in
  `eslint/boundaries.js`.
- A ban on one module or one name is a `no-restricted-imports` entry.
- The custom import rules (`sous-chef/presentation-imports`,
  `view-model-imports`, `support-imports`, `domain-imports`, `store-access`)
  are frozen: a new ban goes in one of the two above, never into them.

## Library rule sets

Three presets carry rules this project would otherwise hand-write, each with the
entries that do not fit named and switched off in `eslint/project.js`:

| Preset                                          | Scope          | Off, and why                                                                                                            |
| ----------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `@graphql-eslint` `flat/operations-recommended` | `**/*.graphql` | `naming-convention`'s fragment casing and `Get` prefix; `no-unused-fragments` (a fragment read from TypeScript)         |
| `eslint-plugin-jest` `flat/recommended`         | test files     | `no-done-callback`, `expect-expect`, `no-conditional-expect`, `no-mocks-import`, `no-export` — deliberate patterns here |
| `eslint-plugin-testing-library` `flat/react`    | test files     | none; `no-dom-import` names `react-native`, the package it guards                                                       |

The GraphQL set's `require-selections` also requires `converged` and
`pageInfo` wherever a type has them (`requireAllFields`): a write reads
whether its answer converged, and a connection page states whether more
follows.

The Jest set's `valid-title` also refuses a title naming a bug, a regression
or a repro (`disallowedWords`), for the test rule in `CLAUDE.md` § How rules
are held.

The testing-library set is the one RNTL's docs recommend. Only RNTL's `render`,
`renderOnDevice` and `renderWithApollo` count as renders
(`testing-library/custom-renders`); left unset, the plugin reads every function
named after rendering, a hook helper included, as one.

## typescript-eslint rules

Type-checked rules the project turns on, each at zero when it was enabled. The
exact options and file scopes are in `eslint/project.js`.

| Rule                                                      | Scope                            | What it holds                                                                                                                                                                  |
| --------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `no-explicit-any`                                         | everywhere                       | No `any`, including `as any`; `no-restricted-syntax` bans `as unknown` / `as never`                                                                                            |
| --------------------------------------------------------- | ----------------------------     | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `no-unnecessary-condition`                                | production `src`                 | A condition the types say cannot matter. No exclusions: widen the over-promising type where it is DECLARED, never delete the guard (`docs/architecture.md` § Type-level gates) |
| `no-unnecessary-type-assertion`                           | typed TS                         | An assertion that changes nothing                                                                                                                                              |
| `consistent-type-assertions`                              | production `src`                 | `as` style; never on an object literal                                                                                                                                         |
| `consistent-type-imports` + `no-import-type-side-effects` | typed TS                         | Type-only imports are `import type`                                                                                                                                            |
| `no-floating-promises` / `no-misused-promises`            | production `src`, tests, e2e     | A promise is awaited, returned, or marked `void`                                                                                                                               |
| `await-thenable`                                          | production `src`, tests, e2e     | `await` only on a thenable                                                                                                                                                     |
| `only-throw-error`                                        | production `src`                 | Throw an `Error` (Apollo's `ErrorLike` allowed)                                                                                                                                |
| `restrict-template-expressions` / `no-base-to-string`     | production `src`                 | No `[object Object]` in a string                                                                                                                                               |
| `no-non-null-assertion`                                   | production `src`                 | No `!`: bind and guard                                                                                                                                                         |
| `switch-exhaustiveness-check`                             | production `src`                 | A `switch` over a union handles every member; `default` does not count                                                                                                         |
| `no-unsafe-assignment`                                    | production `src`                 | An `any` is not assigned to a typed name                                                                                                                                       |
| `no-unsafe-member-access`                                 | production `src`                 | No property is read off an `any`                                                                                                                                               |
| `no-unsafe-call`                                          | production `src`                 | No `any` is called                                                                                                                                                             |
| `no-unsafe-return`                                        | production `src`                 | No function returns an `any`                                                                                                                                                   |
| `no-unsafe-argument`                                      | production `src`                 | No `any` is passed where a type is declared                                                                                                                                    |
| `no-unsafe-enum-comparison`                               | production `src`                 | An enum is compared with its own members                                                                                                                                       |
| `prefer-nullish-coalescing`                               | production `src`                 | `??` over `\|\|`; a blank string falls back through `firstNonBlank`                                                                                                            |
| `ban-ts-comment`                                          | production `src`, tests, e2e     | no `@ts-expect-error`, `@ts-ignore` or `@ts-nocheck`                                                                                                                           |
| `no-deprecated`                                           | `src`, `App.tsx` and `__tests__` | No deprecated API                                                                                                                                                              |
| `no-shadow` / `no-unused-vars`                            | everywhere                       | —                                                                                                                                                                              |

## Compiler flags

`strict` (from `@react-native/typescript-config`) plus, in `tsconfig.json`:

| Flag                               | Why                                                                                             |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- |
| `noUncheckedIndexedAccess`         | `arr[0]`, `record[key]` and a regex capture read as `T \| undefined`, so a guard on one is real |
| `noImplicitOverride`               | An overriding method says `override`, so a renamed base method fails the build                  |
| `noFallthroughCasesInSwitch`       | A `case` cannot silently run into the next                                                      |
| `noUnusedParameters`               | A parameter nothing reads is dead weight or a signature that drifted                            |
| `forceConsistentCasingInFileNames` | An import's casing matches the file, as the case-sensitive CI filesystem requires               |

Typed keys and generated symbols carry more than lint does: `t` takes a
`TranslationKey` (`src/i18n/i18next.d.ts`), operation APIs take generated
documents, and testIDs come from `testIDs.ts` registries.
