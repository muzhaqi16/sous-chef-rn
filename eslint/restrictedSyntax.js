/**
 * `no-restricted-syntax`, shared rather than duplicated: a config object that
 * sets the rule replaces its entries, so an override retyping a shorter list
 * silently un-bans the rest. `restrictedSyntax({ allow })` makes an override
 * name what it drops; `__tests__/lint/restrictedSyntaxAreNotDropped.test.ts`
 * holds that. Each entry's `id` is config-only and is stripped before ESLint
 * sees it — the rule's own schema rejects an unknown property.
 */

const PRODUCTION_SYNTAX = [
  {
    id: 'parseFloat',
    selector:
      "CallExpression[callee.name='parseFloat'], CallExpression[callee.property.name='parseFloat']",
    message:
      'Use parseDecimalInput from #utils/parseDecimalInput instead of parseFloat. parseFloat reads "4,99" as 4 on any device whose keyboard offers a comma, silently saving a wrong number. If this value is machine-generated and never typed, both behave identically — so use parseDecimalInput regardless.',
  },
  {
    id: 'inlineImportType',
    selector: 'TSImportType',
    message:
      'Avoid inline import() types. Import the type at the top of the file instead.',
  },
  {
    id: 'imperativeSheet',
    selector:
      "CallExpression[callee.property.name=/^(present|dismiss)$/][arguments.length=0]:not([callee.object.name='Keyboard'])",
    message:
      'Drive a sheet with the `visible` prop through `Sheet` / `useStandardBottomSheet`, not `present()` / `dismiss()`. Calling `dismiss()` on a modal that was never presented wedges it closed for the rest of the session — the hook guards that, a raw ref does not.',
  },
  {
    id: 'maxFontSizeMultiplier',
    selector: "JSXAttribute[name.name='maxFontSizeMultiplier']",
    message:
      'The font-scale ceiling is global — `MAX_FONT_SCALE` in #theme/foundations/type, applied in the `Text` atom as `theme.maxFontScaleMultiplier`. A per-element cap bounds the OS scale only, leaving its product with the app preference unbounded.',
  },
  {
    id: 'allowFontScaling',
    selector:
      "JSXAttribute[name.name='allowFontScaling'][value.expression.value=false]",
    message:
      'Never disable font scaling — every role must respond to the OS text-size setting. If the layout cannot take the largest size, give the text room or fewer glyphs; the combined ceiling already bounds how far it grows.',
  },
  {
    id: 'handRolledSearch',
    selector:
      "CallExpression[callee.property.name='filter'] CallExpression[callee.property.name='includes'][callee.object.callee.property.name='toLowerCase']",
    message:
      'Use filterByTerm / matchesTerm from #hooks/search/useLocalSearch for a list search, or searchUtils for the fuzzy variant. A hand-rolled filter re-decides what an empty term, a null field and whitespace mean.',
  },
  {
    id: 'borderWidthLiteral',
    selector:
      "Property[key.name=/^border(Top|Bottom|Left|Right|Start|End)?Width$/][value.type='Literal'][value.raw=/^[0-9]/]",
    message:
      'Use a named step of `theme.borderWidth` (none | hairline | thin | medium | thick | heavy) rather than a literal. A literal is a width the theme cannot change.',
  },
  {
    id: 'hitSlopLiteral',
    selector: "JSXAttribute[name.name='hitSlop']:has(Literal[raw=/^[0-9]/])",
    message:
      'Use a step of `hitSlop` from #theme/foundations/sizes (sm | md | lg) rather than a literal.',
  },
  {
    id: 'toastLiteral',
    selector:
      'CallExpression[callee.object.name=/^(toastService|alertService)$/] > Literal[value=/[A-Za-z]{3}/]',
    message:
      'Untranslated string passed to a user-facing toast/alert. Add a key to src/i18n/locales/en.json and pass t(...) — the module-level `t` from #i18n works outside components.',
  },
  {
    id: 'toastServerMessage',
    selector:
      "CallExpression[callee.object.name=/^(toastService|alertService)$/] MemberExpression[property.name='message']",
    message:
      "Never display a server `message`. Settle the write with `settleMutation` (`present: 'none'` when you show it yourself) and show `failure.body` — it resolves the refused field, then the error code, then your localized fallback.",
  },
  {
    id: 'toastTemplateLiteral',
    selector:
      'CallExpression[callee.object.name=/^(toastService|alertService)$/] > TemplateLiteral',
    message:
      'Template literal passed to a user-facing toast/alert. Interpolate through i18next instead — t(key, { name }) — so the sentence stays reorderable, and use _one/_other keys for counts rather than appending an "s".',
  },
  {
    id: 'scheduleOnRNInlineCallback',
    selector:
      'CallExpression[callee.name="scheduleOnRN"] > :matches(ArrowFunctionExpression, FunctionExpression)',
    message:
      'Do not pass inline functions to scheduleOnRN — define the callback in RN runtime scope first. Inline functions inside worklets cause native crashes on Android.',
  },
  {
    id: 'scheduleOnRNTooManyArguments',
    selector: 'CallExpression[callee.name="scheduleOnRN"][arguments.2]',
    message:
      'scheduleOnRN should have at most 2 arguments (function + one primitive). Functions cannot be serialized across the worklet boundary — capture them via RN-scope closure instead.',
  },
  {
    id: 'rnTouchableInSwipeable',
    selector:
      'JSXElement[openingElement.name.name=/^(SwipeableItem|ReanimatedSwipeable)$/] JSXElement[openingElement.name.name=/^(AppPressable|PressableScale|TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback|TouchableNativeFeedback)$/]',
    message:
      "Interactive controls inside a Swipeable must use RNGH's Pressable (`import { Pressable } from 'react-native-gesture-handler'`), not AppPressable/PressableScale/Touchable*. RN touchables don't coordinate with RNGH's gesture arena — they block the swipe or double-fire the row's onPress.",
  },
  {
    id: 'legacyShadowProp',
    selector:
      ':matches(Property[key.name="shadowColor"], Property[key.name="shadowOffset"], Property[key.name="shadowOpacity"], Property[key.name="shadowRadius"])',
    message:
      'Use CSS boxShadow syntax instead of individual shadow properties. Elevation is a step of theme.shadows (src/theme/foundations/shadows.ts).',
  },
  {
    id: 'sharedValueAssignment',
    selector:
      'AssignmentExpression[left.type="MemberExpression"][left.property.name="value"]',
    message:
      'Use .set() instead of .value assignment for SharedValues (React Compiler compatibility). If this is not a SharedValue, refactor to avoid .value mutation.',
  },
  {
    id: 'asConst',
    selector:
      'TSAsExpression[typeAnnotation.type="TSTypeReference"][typeAnnotation.typeName.name="const"]',
    message:
      'Avoid `as const` — let TypeScript infer literal types naturally. Use `as const` only for union type derivation or discriminated unions.',
  },
  {
    id: 'unusedUseUnistyles',
    selector:
      'ExpressionStatement > CallExpression[callee.name="useUnistyles"]',
    message:
      'useUnistyles() called without using its return value has no effect. Destructure what you need: `const { theme } = useUnistyles()`.',
  },
  {
    id: 'combinedUnistyles',
    selector:
      'ArrayExpression > MemberExpression[object.name=/^(styles|variantStyles\\d*)$/] ~ MemberExpression[object.name=/^(styles|variantStyles\\d*)$/]',
    message:
      "Avoid combining multiple `styles.*` on the same element — Unistyles v3 proxies break when spread by reanimated's StyleSheet.flatten(). Use `const variantStyles = styles.useVariants()` instead.",
  },
  {
    id: 'modalPropsOverride',
    selector:
      "JSXSpreadAttribute[argument.name='modalProps'] ~ JSXAttribute[name.name=/^(onChange|animatedIndex)$/]",
    message:
      "Do not override `onChange` or `animatedIndex` after `{...modalProps}` — useStandardBottomSheet supplies both: a composed onChange (drives the global backdrop claim) and the animatedIndex SharedValue (drives backdrop opacity in lockstep with the sheet). Overriding either silently breaks the dim layer. Forward via the hook's options API: `useStandardBottomSheet({ ..., onChange: handler })`.",
  },
  {
    id: 'optimisticResponseCast',
    selector:
      'Property[key.name="optimisticResponse"] TSAsExpression > ObjectExpression:has(Property[key.name="__typename"])',
    message:
      'Do not hand-roll an optimistic response and assert its shape. Build it from `cache.readFragment` plus a spread, so a field the query reads cannot go missing. (`@typescript-eslint/consistent-type-assertions` reports this too on production source; this entry carries it into __mocks__ and __perf__.)',
  },
  {
    id: 'missingPressableLabel',
    selector:
      'JSXElement[openingElement.name.name=/^(AppPressable|Pressable|PressableScale|TouchableOpacity|TouchableHighlight)$/]:has(JSXOpeningElement > JSXAttribute[name.name="onPress"]):not(:has(JSXOpeningElement > JSXAttribute[name.name=/^(accessibilityLabel|aria-label|accessible)$/])):not(:has(JSXElement > JSXExpressionContainer)):not(:has(JSXElement[openingElement.name.name=/Text$/])):not(:has(JSXElement[openingElement.name.property.name="Text"])):not(:has(JSXText[value=/\\S/]))',
    message:
      'A control with no text child needs an `accessibilityLabel` — a screen reader announces it as "button" and nothing else. Give it a label, put a `<Text>` in it, or mark it `accessible={false}` if it is decorative.',
  },
  {
    id: 'callerFallbackAfterResolver',
    selector:
      'LogicalExpression[operator=/^(\\|\\||\\?\\?)$/] > CallExpression.left[callee.name="localizedErrorMessage"]',
    message:
      "Pass the caller's copy INTO `localizedErrorMessage(err, fallback)`, not after it. The resolver always returns a non-empty string, so copy behind `||` or `??` is unreachable — and the resolver never saw the fallback you meant it to use.",
  },
  {
    id: 'asUnknown',
    selector: 'TSAsExpression[typeAnnotation.type="TSUnknownKeyword"]',
    message:
      'Do not use `as unknown` (typically the `x as unknown as T` double-cast) — it fully defeats type checking. Fix the data flow, or widen the type where it is declared.',
  },
  {
    id: 'asNever',
    selector: 'TSAsExpression[typeAnnotation.type="TSNeverKeyword"]',
    message:
      'Do not cast with `as never` — `never` is assignable to every type, so this switches type checking off exactly like `as any`. Delete the hand-written or `unknown` type that forced it so the real type is inferred, or widen the parameter where it is declared.',
  },
  {
    id: 'asRecord',
    selector:
      'TSAsExpression[typeAnnotation.type="TSTypeReference"][typeAnnotation.typeName.name="Record"]',
    message:
      'Do not cast to `Record<…>` — it asserts a shape instead of proving it. Narrow with a type guard (`typeof x === "object" && x !== null`), infer from the source, or declare the type where the value is declared.',
  },
  {
    id: 'asKeyof',
    selector: [
      'TSAsExpression > TSTypeOperator.typeAnnotation[operator="keyof"]',
      'TSAsExpression > TSArrayType.typeAnnotation > TSTypeOperator[operator="keyof"]',
      'TSAsExpression > TSTypeOperator.typeAnnotation[operator="readonly"] > TSArrayType > TSTypeOperator[operator="keyof"]',
      'TSAsExpression > TSTypeReference.typeAnnotation > TSTypeParameterInstantiation > TSTypeOperator[operator="keyof"]',
    ].join(', '),
    message:
      'Do not cast a string to a key with `as keyof …` — it indexes with a key the object may not have, and the read comes back `undefined` under a type that says it cannot. Narrow the key first (`isOwnKey(obj, key)` from `#utils/isOwnKey`, or `key in obj`), iterate a typed list of the keys, or type the key where it is declared.',
  },
  {
    id: 'asTranslationKey',
    selector:
      'TSAsExpression[typeAnnotation.type="TSTypeReference"][typeAnnotation.typeName.name=/^(TranslationKey|ParseKeys)$/]',
    message:
      'Do not cast a string to a translation key — it compiles a key the copy may not declare, which renders as a raw dot-path. Type the field that stores the key `TranslationKey` where it is declared, or check a key built from runtime data with `isTranslationKey` from `#i18n`.',
  },
  {
    id: 'refetchNetworkStatus',
    selector:
      "MemberExpression[object.name='NetworkStatus'][property.name='refetch']",
    message:
      'Do not read a refresh from `NetworkStatus.refetch`: every resync (foreground, API reachable, socket reconnect, queue drained) refetches too, so a spinner or busy state shows for a refresh nobody asked for. Let the refresh set its own flag: `executeRefreshWithFinally(refetch, setRefreshing)` from #utils/finallyHelpers.',
  },
  {
    id: 'sqlString',
    selector:
      'Literal[value=/^\\s*(SELECT|INSERT|UPDATE|DELETE|WITH|PRAGMA|CREATE|DROP|ALTER)\\s/], TemplateLiteral[quasis.0.value.raw=/^\\s*(SELECT|INSERT|UPDATE|DELETE|WITH|PRAGMA|CREATE|DROP|ALTER)\\s/]',
    message:
      'Query rows through Drizzle: `rowDb(store)` over the generated query tables (`*Rows` in a `*Rows.generated.ts`), or `edit.select(rows, where)` inside a write. A SQL string names tables and columns nothing checks until a device runs it. Only the replica kernel (`src/replica/`, the feed engine, the database port) writes SQL.',
  },
];

const HOOK_BODY =
  ':matches(FunctionDeclaration[id.name=/^use[A-Z]/], VariableDeclarator[id.name=/^use[A-Z]/] > :function)';
// A read in a function that runs later — a handler, an effect, a mutation
// callback — is a one-shot snapshot. Anything else in a hook body runs while
// rendering; an array method's callback does too.
const ARRAY_CALLBACK =
  '/^(map|flatMap|filter|find|findLast|findIndex|some|every|reduce|forEach|sort|toSorted)$/';
const DEFERRED_FUNCTION = [
  ':function VariableDeclarator > :function',
  ':function FunctionDeclaration',
  ':function Property > :function',
  `:function CallExpression:not([callee.property.name=${ARRAY_CALLBACK}]) > :function.arguments`,
  ':function ReturnStatement > :function',
  ':function AssignmentExpression > :function',
  ':function JSXExpressionContainer > :function',
];

// Feature hooks only (`eslint/project.js` scopes them): a mutation, cache or
// offline module reads the cache to write it, never to render.
const FEATURE_HOOK_SYNTAX = [
  {
    id: 'renderTimeReadFragment',
    selector: `${HOOK_BODY} CallExpression[callee.property.name='readFragment']:not(${DEFERRED_FUNCTION.map(
      fn => `${fn} CallExpression`,
    ).join(', ')})`,
    message:
      'Read cached data while rendering with `useFragment` — `from: x ?? null` for one entity, an ARRAY `from` (`useFragmentList` from #hooks/apollo/useFragmentList) for a list. A render-time `readFragment` is recomputed only when its inputs change, and a masked query result keeps its identity when only masked fields change, so the read goes stale. A one-shot read inside a handler, effect or mutation callback is fine.',
  },
];

// UI over actions that fire their own haptic through the `haptics` port. A
// control that fires one too buzzes twice, and repeats the action's guard.
const ACTION_CALLER_SYNTAX = [
  {
    id: 'actionHapticAtCaller',
    selector:
      "CallExpression[callee.object.name='HapticService'][callee.property.name=/^(selection|warning)$/]",
    message:
      "These actions fire their own haptic through the `haptics` port, so every control that runs one gives the same feedback. Run the action without a haptic of your own; a control's press feedback (`HapticService.light()`) stays the control's. See docs/ui-layer.md.",
  },
];

const FIELD_POLICY_SYNTAX = [
  {
    id: 'fieldPolicyReadsRowId',
    selector:
      "CallExpression:matches([callee.name='readField'], [callee.property.name='readField'])[arguments.0.value='id']",
    message:
      "A field policy's `merge` runs before the rows of the same answer are stored, so `readField('id', row)` is undefined for a row that selects its parent, and the row is dropped. Read the id from the reference: `readEdgeNodeId` in src/apollo/cacheFieldPolicies.ts (__tests__/apollo/normalizedRowMergeProbe.test.ts).",
  },
];

// Test-suite hygiene. A separate list because the production entries are off
// for tests, and one rule id cannot carry both sets.
const TEST_SYNTAX = [
  {
    id: 'typenameAsConst',
    selector:
      "Property[key.name='__typename'] > TSAsExpression > TSTypeReference[typeName.name='const']",
    message:
      "Do not assert `__typename` with `as const`. Annotate the fixture with its document's type instead — `MockDataFor<typeof XDocument>`, `QueryDataFor<typeof XDocument>` or the generated fragment — which narrows every `__typename` inside it AND fails when the selection gains a field the fixture omits.",
  },
  {
    id: 'apolloReactMock',
    selector:
      'CallExpression[callee.object.name="jest"][callee.property.name="mock"][arguments.0.value="@apollo/client/react"]',
    message:
      'Use renderHookWithApollo / renderWithApollo from __tests__/helpers/apolloMockProvider.tsx instead. Direct jest.mock of @apollo/client/react couples tests to operation names, bypasses the real cache, and breaks under refactors.',
  },
  {
    id: 'rawCacheSeed',
    selector: 'CallExpression[callee.property.name=/^write(Query|Fragment)$/]',
    message:
      'Seed with seedQuery / seedFragment from __tests__/helpers/apolloMockProvider: they complete `data` from the SDL as a mock is, so a seed states only what the test asserts on and a field a query gains breaks no test. A raw write takes every selected field by hand.',
  },
  {
    id: 'fixedSleep',
    selector:
      "NewExpression[callee.name='Promise'] CallExpression[callee.name='setTimeout']",
    message:
      "A promise a timer resolves makes the result depend on a clock. Await the thing itself: the mutation, `loadMore`, `whenIdle()`, or an operation through `operationLog()` from __tests__/helpers/operationLog; a held mock sets the order of answers. Never a fake clock either: it ties the test to the code's timers. docs/development.md § Testing.",
  },
  {
    id: 'realTimeWait',
    selector:
      "ImportDeclaration[source.value='@testing-library/react-native'] ImportSpecifier[imported.name=/^waitFor/], CallExpression[callee.property.name=/^find(All)?By[A-Z]/], CallExpression[callee.name=/^find(All)?By[A-Z]/]",
    message:
      "`waitFor` and `findBy*` wait on a timeout, so the worker can still decide the result. Await the thing itself inside `act`, then a plain query: an operation's `requested` or `answered` from `operationLog()` (__tests__/helpers/operationLog, passed in `links`), a read in flight joined with `client.query` (`renderWithApollo` returns `client`), or the write's promise. Never a fake clock instead: it ties the test to the code's timers, and one that re-arms never drains. docs/development.md § Testing.",
  },
  {
    id: 'bareInMemoryCache',
    selector:
      'Program:has(ImportDeclaration[source.value=/apolloMockProvider$/]) NewExpression[callee.name="InMemoryCache"]',
    message:
      'Use makeCache() from __tests__/helpers/apolloMockProvider (or let renderWithApollo build it). A bare InMemoryCache has no type policies and no possibleTypes, so the suite exercises a cache the app never runs.',
  },
];

const entries = (list, allow, add) => [
  'error',
  ...list
    .filter(entry => !allow.includes(entry.id))
    .map(({ id, ...rest }) => rest),
  ...add,
];

/** `allow`: ids to drop. `add`: extra `{ selector, message }` entries. */
const restrictedSyntax = ({ allow = [], add = [] } = {}) =>
  entries(PRODUCTION_SYNTAX, allow, add);

/** The production set plus the bans that hold in feature hooks only. */
const restrictedSyntaxForFeatureHooks = ({ allow = [], add = [] } = {}) =>
  entries([...PRODUCTION_SYNTAX, ...FEATURE_HOOK_SYNTAX], allow, add);

/** The production set plus the bans that hold in UI whose actions own their haptic. */
const restrictedSyntaxForActionCallers = ({ allow = [], add = [] } = {}) =>
  entries([...PRODUCTION_SYNTAX, ...ACTION_CALLER_SYNTAX], allow, add);

/** The production set plus the bans that hold in a cache field policy. */
const restrictedSyntaxForFieldPolicies = ({ allow = [], add = [] } = {}) =>
  entries([...PRODUCTION_SYNTAX, ...FIELD_POLICY_SYNTAX], allow, add);

/** The test-only set; production entries do not apply to test files. */
const restrictedSyntaxForTests = ({ allow = [], add = [] } = {}) =>
  entries(TEST_SYNTAX, allow, add);

module.exports = {
  restrictedSyntax,
  restrictedSyntaxForTests,
  restrictedSyntaxForFeatureHooks,
  restrictedSyntaxForActionCallers,
  restrictedSyntaxForFieldPolicies,
  PRODUCTION_SYNTAX,
  FEATURE_HOOK_SYNTAX,
  ACTION_CALLER_SYNTAX,
  FIELD_POLICY_SYNTAX,
  TEST_SYNTAX,
};
