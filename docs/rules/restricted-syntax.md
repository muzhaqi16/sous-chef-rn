# `no-restricted-syntax` entries

Bans that are a single esquery selector carry no logic beyond matching, so they
are entries of the stock `no-restricted-syntax` rule rather than rules of their
own. They live in [`eslint/restrictedSyntax.js`](../../eslint/restrictedSyntax.js).

Two things follow from that rule being a single id:

- **An override replaces the whole list.** A block that retypes
  `no-restricted-syntax` un-bans everything it leaves out, so overrides call
  `restrictedSyntax({ allow: [...], lists: [...] })`, naming what they drop and
  the scoped lists they add. A file under two scopes takes a composed block
  (`both()` in `eslint/project.js`) holding both lists.
  `__tests__/lint/restrictedSyntaxAreNotDropped.test.ts` holds that.
- **Production and test entries are separate lists.** The production set is off
  for tests, and one id cannot carry both; test files get
  `restrictedSyntaxForTests()`.

Each entry's `id` is config-only — the rule's schema rejects an unknown
property, so the helper strips it before ESLint sees the entry.
`__tests__/lint/restrictedSyntaxEntries.test.ts` lints a fixture per id.

## Production entries

| Id                             | Bans                                                                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parseFloat`                   | `parseFloat` / `Number.parseFloat`; use `parseDecimalInput`.                                                                                                               |
| `inlineImportType`             | An inline `import('…').T` type.                                                                                                                                            |
| `imperativeSheet`              | Zero-argument `present()` / `dismiss()` on a sheet ref.                                                                                                                    |
| `maxFontSizeMultiplier`        | A per-element font-scale cap.                                                                                                                                              |
| `allowFontScaling`             | `allowFontScaling={false}`.                                                                                                                                                |
| `handRolledSearch`             | `.filter(… .toLowerCase().includes(…))`.                                                                                                                                   |
| `borderWidthLiteral`           | A numeric literal on any `border*Width`.                                                                                                                                   |
| `hitSlopProp`                  | Any `hitSlop` prop; lay the target out at the floor and pull it by its slack.                                                                                              |
| `toastLiteral`                 | An untranslated string into `toastService` / `alertService`.                                                                                                               |
| `toastServerMessage`           | A server `message` into either service.                                                                                                                                    |
| `toastTemplateLiteral`         | A template literal into either service.                                                                                                                                    |
| `scheduleOnRNInlineCallback`   | An inline function passed to `scheduleOnRN`: react-native-worklets 0.14 throws for one created inside a worklet (native `JSIWorkletsModuleProxy.cpp`, so no Jest probe).   |
| `scheduleOnRNTooManyArguments` | A third argument to `scheduleOnRN`: the one-value limit is the project's choice, not the library's.                                                                        |
| `rnTouchableInSwipeable`       | An RN-based touchable inside a `Swipeable`.                                                                                                                                |
| `legacyShadowProp`             | `shadowColor` / `shadowOffset` / `shadowOpacity` / `shadowRadius`.                                                                                                         |
| `sharedValueAssignment`        | Writing a SharedValue with `.value =` instead of `.set()`.                                                                                                                 |
| `asConst`                      | `as const`.                                                                                                                                                                |
| `unusedUseUnistyles`           | `useUnistyles()` as a bare statement.                                                                                                                                      |
| `combinedUnistyles`            | A `styles.*` entry spread into an object; merge styles in an array.                                                                                                        |
| `modalPropsOverride`           | `onChange` / `animatedIndex` after `{...modalProps}`.                                                                                                                      |
| `optimisticResponseCast`       | A hand-rolled, asserted `optimisticResponse` literal.                                                                                                                      |
| `missingPressableLabel`        | A pressable with no text child and no `accessibilityLabel`.                                                                                                                |
| `callerFallbackAfterResolver`  | `localizedErrorMessage(err) \|\| t(…)` — copy behind the operator is dead.                                                                                                 |
| `asUnknown`                    | `as unknown`, typically the `x as unknown as T` double cast.                                                                                                               |
| `asNever`                      | `as never`.                                                                                                                                                                |
| `asRecord`                     | `as Record<…>`.                                                                                                                                                            |
| `asKeyof`                      | `as keyof …`, and a key list asserted as `(keyof …)[]` or `Array<keyof …>`.                                                                                                |
| `asTranslationKey`             | `as TranslationKey` / `as ParseKeys`.                                                                                                                                      |
| `refetchNetworkStatus`         | `NetworkStatus.refetch`; use `usePullToRefresh`.                                                                                                                           |
| `sqlString`                    | A string starting a SQL statement; query rows through `rowDb` (Drizzle).                                                                                                   |
| `inactiveBehaviorOutsideHome`  | `inactiveBehavior` anywhere but HomeTabs' `screenOptions` and the root `Home` screen, each typed by a `satisfies`.                                                         |
| `recipeDetailLink`             | A `linking` path on `RecipeDetail`; links go through `RecipeLink`.                                                                                                         |
| `edgeToEdgeLayoutUse`          | `edgeToEdgeScreenLayout` outside the three hero registrations.                                                                                                             |
| `navigatorLayoutUse`           | `navigatorScreenLayout` outside `RootNavigator.tsx`.                                                                                                                       |
| `alertCarriesNews`             | An `alertService.alert` whose title or body is a success or news key; alerts are for failures and questions, news is a toast.                                              |
| `moduleLevelProse`             | An English literal in a module-level table's copy property (`title`, `label`, `instruction`, …); store a key.                                                              |
| `moduleLevelTranslate`         | `t(…)` in a module-level initializer; it runs once, before the language is known. Translate where it renders.                                                              |
| `getI18nCall`                  | `getI18n()` outside `src/i18n`; translate through `t` from `#i18n`.                                                                                                        |
| `typedAmountNumber`            | `Number(…)` on typed text (a `…Input` value, or a field with a numeric keypad); use `parseDecimalInput`, which reads the device's separator.                               |
| `quantityKeypad`               | A `numbers-and-punctuation` keypad, which Android opens as the full keyboard; type a quantity in `QuantityTextInput`.                                                      |
| `rawPersist`                   | `zustand/middleware`'s `persist` reached by `require` or `import()`, or `persist.setOptions({ name })`; persist through `persistStore`.                                    |
| `oneShotNetworkOnly`           | `fetchPolicy: 'network-only'` on `client.query`; a one-shot read takes the client default unless it is listed under Exemptions.                                            |
| `setFailureHandler`            | `queueManager.setFailureHandler`; `registerQueueFailureHandler` is its one registration.                                                                                   |
| `controllerInputWithoutRef`    | Inside a `Controller`'s `render`, a named text input (a tag ending `Input`, `TextArea` or `Counter`) without `ref`, or an inline autocomplete without `chaining.inputRef`. |
| `formMessageTiming`            | `mode` or `reValidateMode` in `useForm`, and `shouldValidate: true`; every form is checked at Save, then as each field changes (`shouldValidate: isSubmitted`).            |
| `devGatedMetric`               | `Telemetry.increment` / `gauge` / `histogram` in an arm only a dev build runs: `if (__DEV__ …)`, the `else` of `if (!__DEV__)`, `__DEV__ ? … :`, `__DEV__ && …`.           |
| `markHomeAsDefaultSender`      | Sending `MarkHomeAsDefault` (a `useMutation`, `useLocalWrite` or `sendLocalWrite` of it, or a second `defineRowWrite`) outside `useMarkHomeAsDefault`.                     |
| `refetchByName`                | A query named by string in `refetchQueries` / `include`, or a list the selector cannot read; use `refetchByName`, typed by the generated `QueryName`.                      |
| `rawConnectivity`              | `useIsOnline()` or an `isOnline` read; offline is `useIsApiUnavailable` (`isApiUnavailable` outside React).                                                                |
| `fetchMore`                    | `fetchMore`, its name in a string included; ask for a page through the list's `fetchPage`.                                                                                 |
| `transientQueryResync`         | A search, preview or analytics query (`TRANSIENT_DOCUMENT`) without `refetchOn: false` on every arm of its options.                                                        |
| `useMutationOnError`           | `onError` on `useMutation`; a failed write settles through `settleMutation`.                                                                                               |
| `unwrapPayload`                | `unwrapPayload`; narrow with `appliedPayload(data)`.                                                                                                                       |
| `localizedUnitField`           | Reading a unit's `localizedName` / `localizedSymbol` for logic; compare the canonical `symbol` / `name`.                                                                   |
| `bareMockedResponse`           | A `MockedResponse` annotation with no type argument; use `MockFor<typeof Doc>` or `recordMock`. Also a test-only entry.                                                    |
| `largeFontSizeWithoutLeading`  | A style with `fontSize` ≥ 24 (literal, or `fontSize['2xl']`+) and no own `lineHeight`; the `body` line box clips it.                                                       |
| `listUnderControlsTakesLeadIn` | `useScreenListInset()` without `belowControls: true` in a file rendering `ListWithControls`.                                                                               |
| `outcomeHapticBesideToast`     | `HapticService.success/error/warning()` and `toastService.success/error/warning()` as statements of one block; the toast host fires the haptic.                            |
| `pageGutterRead`               | Reading `….layout.pageGutter` outside the gutter authors listed in `eslint/project.js`.                                                                                    |
| `listSheetSkipsGutter`         | A file rendering `<Sheet mode="list">` that reads no `layout.pageGutter`.                                                                                                  |
| `chipScrollRowHostFlush`       | A `ChipScrollRow` host supplying no inset (`gutter="page"`, `styles.gutter`, `layout.pageGutter`).                                                                         |
| `skeletonListFlush`            | A run of skeleton rows (`Array.from({ length })`) that reads no `layout.pageGutter`.                                                                                       |
| `sheetHidesCard`               | In a sheet host, a top-level style filled `theme.colors.surface` with no `borderWidth`/`borderColor`.                                                                      |
| `sheetNestsScrollable`         | A vertical list or scroll view (a tag ending `FlashList`, `FlatList`, `SectionList` or `ScrollView`) in a file rendering a `Sheet` without `mode="list"`.                  |
| `handRolledSafeArea`           | Any `SafeAreaView`; the navigator and `Screen` own the insets.                                                                                                             |
| `plainBackOnScreen`            | `<Screen header={{ back: goBack }}>` (or `() => goBack()`, `() => navigation.goBack()`); use `SubScreen`.                                                                  |
| `gutterOffWithoutList`         | `<Screen\|SubScreen gutter="none">` without `scroll="list"`.                                                                                                               |
| `toastProviderWraps`           | `<ToastProvider>…</ToastProvider>`; it mounts as a leaf.                                                                                                                   |
| `flashListHalfWired`           | A file calling `useFlashListPerformance` without both `perfCallbacks.CellRendererComponent` and `perfCallbacks.onCommitLayoutEffect` props.                                |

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

| Id                      | Bans                                                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fieldPolicyReadsRowId` | `readField('id', …)`; a row that selects its parent is not stored yet when the merge runs, so the read is `undefined`. Use `readEdgeNodeId` (`normalizedRowMerge.library.test.ts`). |

## File-scoped entries

Each list is added by the override in `eslint/project.js` for the files it
names, through `restrictedSyntax({ lists: [...] })`, on top of the production
set.

| Id                                            | Files                                              | Bans                                                                                                                                          |
| --------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `bareSessionError`                            | The session path: `refreshToken.ts`, `authLink.ts` | `new Error(…)`; throw a `SessionError` with its code. The queue withdraws a write whose failure carries no code.                              |
| `entryImportOrder`                            | `index.js`                                         | Not importing the startup clock, the profiler, the crypto polyfill, `installNativePlatform`, then `persistedStores`, first and in that order. |
| `entryFirstStatement`                         | `index.js`                                         | A first statement other than `startPersistedStores();`.                                                                                       |
| `gutterAuthorStoppedReading`                  | The gutter authors                                 | A listed author that reads no `layout.pageGutter`.                                                                                            |
| `gutterAuthorZeroesGutter`                    | The gutter authors                                 | `paddingHorizontal: 0` / `marginHorizontal: 0`.                                                                                               |
| `rowPrimitiveDrawsCard`                       | `src/styles/commonStyles.ts`                       | Margin, corner radius, `borderWidth`, `boxShadow` or `theme.shadows` in `rowSurface` / `rowContent`.                                          |
| `rowWrapperOrClip`                            | `src/styles/commonStyles.ts`                       | A `rowWrapper` or `rowClip` style.                                                                                                            |
| `rowShellInsetsItself`                        | `src/components/atoms/RowCard.tsx`                 | A horizontal margin or padding in `card`.                                                                                                     |
| `rowCardDrawsNoCard`                          | `src/components/atoms/RowCard.tsx`                 | A `card` without `radii.xl`, `shadows.card`, `layout.rowGap`, or a `clip` without `overflow: 'hidden'`.                                       |
| `screenRendersNoScaffold`                     | `src/features/*/screens/**/*.tsx`                  | A screen file rendering no `Screen` or preset.                                                                                                |
| `exemptScreenRendersScaffold`                 | `BarcodeScannerScreen.tsx`, `PantryItemScreen.tsx` | An exempt screen that renders a scaffold.                                                                                                     |
| `toastBeforeBackdrop`                         | `App.tsx`                                          | A `ToastProvider` that is not a later sibling of `GlobalBackdrop`, or a second one.                                                           |
| `toastHostContext`                            | `src/components/molecules/Toast.tsx`               | `createContext`.                                                                                                                              |
| `themedRefreshControlBase`                    | `src/components/atoms/themedComponents.tsx`        | `ThemedRefreshControl` not built on RNGH's `RefreshControl`.                                                                                  |
| `plainRefreshControlBase`                     | `src/components/atoms/themedComponents.tsx`        | `PlainScrollRefreshControl` not built on RN's `RefreshControl`.                                                                               |
| `largeFontSizeWithoutLeadingButQuantityInput` | `QuantityEditSheet.tsx`                            | `largeFontSizeWithoutLeading`, less the TextInput's `quantityInput` style.                                                                    |

## GraphQL document entries

Every `.graphql` document, through `restrictedSyntaxForDocuments()`: the
selectors match the `@graphql-eslint` parser's AST, so no production entry
applies there.

| Id                                  | Bans                                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `mutationRootFieldCount`            | A mutation selecting other than one top-level field (`__typename` counts).                                                            |
| `mutationWithoutErrorArm`           | A mutation selecting arms of its result union without an `... on Error` or `*Error` arm.                                              |
| `refusalWithoutDisposition`         | An `... on Error` arm or a `failure { }` without `disposition`.                                                                       |
| `mutationWithoutValidationErrorArm` | A mutation whose result union can answer `ValidationError` (read from the schema) without an `... on ValidationError` arm.            |
| `validationErrorArmWithoutIssues`   | A mutation's `... on ValidationError` arm without `issues { path }`.                                                                  |
| `priceReadinessOutsidePrompt`       | `priceReadiness` anywhere but `query PricePromptReadiness`, a fragment included.                                                      |
| `partialPurchaseInfo`               | A `purchaseInfo` selection that is not the shared fragment, the whole record, `{ isPurchased }` or `{ isPurchased movedToPantryAt }`. |
| `personWithoutDisplayName`          | A `User` selection carrying `email` without `displayName` (the names returning `User` are read from the schema).                      |
| `aliasedKeyField`                   | Another field aliased as `id`.                                                                                                        |

## Test-only entries

| Id                   | Bans                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `apolloReactMock`    | `jest.mock('@apollo/client/react')`.                                                                                                       |
| `bareInMemoryCache`  | `new InMemoryCache()` in a suite that imports the Apollo mock helper.                                                                      |
| `componentTreeRead`  | `UNSAFE_*` or the renderer's `findAll` / `findByType` / `findByProps` in a test. Query what the person perceives; RNTL 14 removes them.    |
| `fixedSleep`         | A promise `setTimeout` resolves. Await the thing itself (`findBy*`, a signal); a delay the code sets steps the fake clock by its constant. |
| `navigatorStateRead` | `getCurrentRoute` / `getCurrentOptions` / `getRootState` in a test. Assert the screen that shows.                                          |
| `rawCacheSeed`       | `cache.writeQuery` / `writeFragment` in a test. Use `seedQuery` / `seedFragment`, which complete from the SDL.                             |
| `typenameAsConst`    | `__typename: 'X' as const`, which no generated type checks; type the fixture by its document.                                              |
| `bareMockedResponse` | A `MockedResponse` annotation with no type argument; use `MockFor<typeof Doc>` or `recordMock`.                                            |

## Exemptions

Overrides in `eslint/project.js`, each for a set of files:

| Files                                                                                                                                             | Allows                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `src/utils/parseDecimalInput.ts`                                                                                                                  | `parseFloat`                                              |
| The replica kernel, the SQLite port                                                                                                               | `sqlString`                                               |
| The bottom-sheet hooks and owners                                                                                                                 | `imperativeSheet`                                         |
| The seed helper, cache probes, `core-portability`                                                                                                 | `rawCacheSeed`                                            |
| `__tests__/helpers/apolloMockProvider.tsx` (`recordMock`'s builder)                                                                               | `rawCacheSeed`, `bareMockedResponse`                      |
| Node tooling (`**/*.{js,mjs,cjs}`; `index.js` keeps the list)                                                                                     | `moduleLevelProse`, `fetchMore`, `handRolledSafeArea`     |
| The e2e specs                                                                                                                                     | `moduleLevelProse`                                        |
| The three hero registrations                                                                                                                      | `edgeToEdgeLayoutUse`                                     |
| `src/navigation/RootNavigator.tsx`                                                                                                                | `navigatorLayoutUse`                                      |
| `src/navigation/layouts/TopInsetLayout.tsx`                                                                                                       | `edgeToEdgeLayoutUse`, `navigatorLayoutUse`               |
| `src/i18n`                                                                                                                                        | `getI18nCall`                                             |
| `fetchPage.ts`, `deviceCredential.ts`, `useRecipeIngredientMatching.ts`                                                                           | `oneShotNetworkOnly`                                      |
| `src/apollo/offlineQueue/queueManager.ts`                                                                                                         | `rawConnectivity`, `oneShotNetworkOnly`                   |
| `src/apollo/offlineQueue/queueFailureHandler.ts`                                                                                                  | `rawConnectivity`, `setFailureHandler`                    |
| `useMarkHomeAsDefault.ts`                                                                                                                         | `markHomeAsDefaultSender`                                 |
| `src/apollo/utils/refetchByName.ts`                                                                                                               | `refetchByName`                                           |
| The transport: `src/apollo/{links,offlineQueue}`, `src/store`, `src/services/telemetry`, `useOnlineQueueSync`, `useSubscriptionTransportRecovery` | `rawConnectivity`                                         |
| `formatQuantity.ts`, `useUnitAutocomplete.ts`, `useResolveUnit.ts`                                                                                | `localizedUnitField`                                      |
| The gutter authors                                                                                                                                | `pageGutterRead`                                          |
| `QuantityEditSheet.tsx`                                                                                                                           | `largeFontSizeWithoutLeading` (its list adds the variant) |
| The `ChipScrollRow` hosts inside an inset container                                                                                               | `chipScrollRowHostFlush`                                  |
| The skeleton lists inside a padded container                                                                                                      | `skeletonListFlush`                                       |
| `src/components/templates/SubScreen.tsx`                                                                                                          | `plainBackOnScreen`                                       |
