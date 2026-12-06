# `no-restricted-syntax` entries

Bans that are a single esquery selector carry no logic beyond matching, so they
are entries of the stock `no-restricted-syntax` rule rather than rules of their
own. They live in [`eslint/restrictedSyntax.js`](../../eslint/restrictedSyntax.js).

Two things follow from that rule being a single id:

- **An override replaces the whole list.** A block that retypes
  `no-restricted-syntax` un-bans everything it leaves out, so overrides call
  `restrictedSyntax({ allow: [...] })` and name what they drop.
  `__tests__/lint/restrictedSyntaxAreNotDropped.test.ts` holds that.
- **Production and test entries are separate lists.** The production set is off
  for tests, and one id cannot carry both; test files get
  `restrictedSyntaxForTests()`.

Each entry's `id` is config-only — the rule's schema rejects an unknown
property, so the helper strips it before ESLint sees the entry.
`__tests__/lint/restrictedSyntaxEntries.test.ts` lints a fixture per id.

## Production entries

| Id                             | Bans                                                                        |
| ------------------------------ | --------------------------------------------------------------------------- | --- | ----------------------------------------- |
| `parseFloat`                   | `parseFloat` / `Number.parseFloat`; use `parseDecimalInput`.                |
| `inlineImportType`             | An inline `import('…').T` type.                                             |
| `imperativeSheet`              | Zero-argument `present()` / `dismiss()` on a sheet ref.                     |
| `maxFontSizeMultiplier`        | A per-element font-scale cap.                                               |
| `allowFontScaling`             | `allowFontScaling={false}`.                                                 |
| `handRolledSearch`             | `.filter(… .toLowerCase().includes(…))`.                                    |
| `borderWidthLiteral`           | A numeric literal on any `border*Width`.                                    |
| `hitSlopLiteral`               | A numeric literal in `hitSlop`; use a step of `hitSlop` (`sizes.ts`).       |
| `toastLiteral`                 | An untranslated string into `toastService` / `alertService`.                |
| `toastServerMessage`           | A server `message` into either service.                                     |
| `toastTemplateLiteral`         | A template literal into either service.                                     |
| `scheduleOnRNInlineCallback`   | An inline function passed to `scheduleOnRN`.                                |
| `scheduleOnRNTooManyArguments` | A third argument to `scheduleOnRN`.                                         |
| `rnTouchableInSwipeable`       | An RN-based touchable inside a `Swipeable`.                                 |
| `legacyShadowProp`             | `shadowColor` / `shadowOffset` / `shadowOpacity` / `shadowRadius`.          |
| `sharedValueAssignment`        | Writing a SharedValue with `.value =` instead of `.set()`.                  |
| `asConst`                      | `as const`.                                                                 |
| `unusedUseUnistyles`           | `useUnistyles()` as a bare statement.                                       |
| `combinedUnistyles`            | Two sibling `styles.*` in one style array.                                  |
| `modalPropsOverride`           | `onChange` / `animatedIndex` after `{...modalProps}`.                       |
| `optimisticResponseCast`       | A hand-rolled, asserted `optimisticResponse` literal.                       |
| `missingPressableLabel`        | A pressable with no text child and no `accessibilityLabel`.                 |
| `callerFallbackAfterResolver`  | `localizedErrorMessage(err)                                                 |     | t(…)` — copy behind the operator is dead. |
| `asUnknown`                    | `as unknown`, typically the `x as unknown as T` double cast.                |
| `asNever`                      | `as never`.                                                                 |
| `asRecord`                     | `as Record<…>`.                                                             |
| `asKeyof`                      | `as keyof …`, and a key list asserted as `(keyof …)[]` or `Array<keyof …>`. |
| `asTranslationKey`             | `as TranslationKey` / `as ParseKeys`.                                       |
| `refetchNetworkStatus`         | `NetworkStatus.refetch`; use `executeRefreshWithFinally`.                   |
| `sqlString`                    | A string starting a SQL statement; query rows through `rowDb` (Drizzle).    |

`as any` and `as any[]` are not here: `@typescript-eslint/no-explicit-any`
reports the `any` itself, everywhere. `optimisticResponseCast` overlaps
`@typescript-eslint/consistent-type-assertions` on production source and exists
to carry the ban into `__mocks__` and `__perf__`, which the type-aware block
does not lint.

## Feature-hook entries

Scoped by the override in `eslint/project.js` to `src/features/**/hooks/**`,
mutation hooks (`hooks/mutations/`) excluded; `cache/` and `offline/` modules
sit outside it. `restrictedSyntaxForFeatureHooks()` is the production set plus
these.

| Id                       | Bans                                                                                                                                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `renderTimeReadFragment` | `readFragment` in a `use*` function body, an array method's callback included; use `useFragment` (`from: x ?? null`), or `useFragmentList` (an array `from`) for a list. A read in a handler, effect or mutation callback is allowed. |

The selector sees only the hook's own body: a module-level helper that reads
the cache and is called while rendering passes it, and is held by review.

## Action-caller entries

Scoped by the override in `eslint/project.js` to the `.tsx` files under
`src/features/shoppingList/{components,screens}/`, whose actions fire their own
haptic through the `haptics` port. `restrictedSyntaxForActionCallers()` is the
production set plus these.

| Id                     | Bans                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `actionHapticAtCaller` | `HapticService.selection()` / `.warning()`; the action fires it. A control's press feedback (`HapticService.light()`) is allowed. |

## Field-policy entries

Scoped by the override in `eslint/project.js` to `src/apollo/cacheFieldPolicies.ts`
and every feature's `cache/typePolicies.ts`. A `cache.modify` modifier reads
stored rows, so it may read an id. `restrictedSyntaxForFieldPolicies()` is the
production set plus these.

| Id                      | Bans                                                                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fieldPolicyReadsRowId` | `readField('id', …)`; a row that selects its parent is not stored yet when the merge runs, so the read is `undefined`. Use `readEdgeNodeId` (`normalizedRowMergeProbe.test.ts`). |

## Test-only entries

| Id                  | Bans                                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `apolloReactMock`   | `jest.mock('@apollo/client/react')`.                                                                           |
| `bareInMemoryCache` | `new InMemoryCache()` in a suite that imports the Apollo mock helper.                                          |
| `fixedSleep`        | A promise `setTimeout` resolves. Await the thing itself, never a clock, real or fake.                          |
| `rawCacheSeed`      | `cache.writeQuery` / `writeFragment` in a test. Use `seedQuery` / `seedFragment`, which complete from the SDL. |
| `realTimeWait`      | `waitFor` / `findBy*` in a test. Await the thing itself (`operationLog`, `client.query`), never a fake clock.  |
| `typenameAsConst`   | `__typename: 'X' as const` in place of typing the fixture.                                                     |

## Exemptions

A file-scoped override in `eslint/project.js`, never a disable comment:

| Files                                             | Allows            |
| ------------------------------------------------- | ----------------- |
| `src/utils/parseDecimalInput.ts`                  | `parseFloat`      |
| The replica kernel, the SQLite port               | `sqlString`       |
| The bottom-sheet hooks and owners                 | `imperativeSheet` |
| The seed helper, cache probes, `core-portability` | `rawCacheSeed`    |
