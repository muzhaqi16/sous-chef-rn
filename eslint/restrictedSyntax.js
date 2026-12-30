/**
 * `no-restricted-syntax`, shared rather than duplicated: a config object that
 * sets the rule replaces its entries, so an override retyping a shorter list
 * silently un-bans the rest. `restrictedSyntax({ allow, lists })` makes an
 * override name what it drops and which scoped lists it adds;
 * `__tests__/lint/restrictedSyntaxAreNotDropped.test.ts` holds that. Each
 * entry's `id` is config-only and is stripped before ESLint sees it — the
 * rule's own schema rejects an unknown property.
 *
 * esquery 1.7 never matches a chained relative `:has(> A > B)`: the leading
 * `>` binds the whole chain. A path inside `:has` nests: `:has(> A:has(> B))`.
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  buildSchema,
  getNamedType,
  isInterfaceType,
  isObjectType,
  isUnionType,
  Kind,
  parse,
} = require('graphql');

// ── Selector building blocks ──

// An alert's title or body resolving a news key (`t('success.saved')`).
const ALERT =
  "CallExpression[callee.object.name='alertService'][callee.property.name='alert']";
const TRANSLATE =
  'CallExpression:matches([callee.name=/t(Global)?$/], [callee.property.name=/t(Global)?$/])';
const NEWS =
  '/^success\\.|Success(Body)?$|^labels\\.(done|copied)$|\\.(sent|updated)(Title|Body)$/';
const HEAD = ':matches(:nth-child(1), :nth-child(2))';

// Copy in a module-level table: a copy-named property of a top-level `const`.
const COPY_PROPS = [
  'title',
  'label',
  'placeholder',
  'message',
  'description',
  'subtitle',
  'subtext',
  'text',
  'body',
  'summary',
  'instruction',
  'emptyText',
  'emptyMessage',
  'emptyTitle',
  'emptyStateMessage',
  'emptyStateSubtext',
  'header',
  'heading',
  'caption',
  'hint',
  'helperText',
  'errorText',
  'confirmText',
  'cancelText',
  'confirmLabel',
  'cancelLabel',
  'buttonText',
  'buttonLabel',
  'actionLabel',
  'accessibilityLabel',
  'accessibilityHint',
  'modalTitle',
  'searchPlaceholder',
];
const COPY_KEY = `/^(${COPY_PROPS.join('|')})$/`;
const COPY_PROPERTY = `Property[computed=false]:matches([key.name=${COPY_KEY}], [key.value=${COPY_KEY}])`;
const MODULE_CONST =
  ":matches(Program > VariableDeclaration[kind='const'], Program > ExportNamedDeclaration > VariableDeclaration[kind='const']) > VariableDeclarator";
const PROSE = "/^[A-Z][a-z]+(?:[ \\x2F][A-Za-z0-9&'’,.!?-]+)+$/";

// A typed amount: a decimal keypad in the file, or a `*PriceInput`-style value.
const KEYPAD =
  "JSXAttribute[name.name='keyboardType']:matches([value.value=/^(decimal-pad|numeric)$/], [value.expression.value=/^(decimal-pad|numeric)$/])";
const AMOUNT = '/^\\w*(budget|price|amount|cost|quantity)\\w*Input$/i';

// A refetch that names a query, or holds its list where the lint cannot read it.
const P_INCLUDE =
  "CallExpression[callee.property.name='refetchQueries'] > ObjectExpression > Property:matches([key.name='include'], [key.value='include'])";
const P_OPTION =
  "Property:matches([key.name='refetchQueries'], [key.value='refetchQueries'])";
const ALLOWED_VALUE =
  "[value.type='ArrayExpression'], [value.type='ConditionalExpression'], [value.type='ArrowFunctionExpression'], [value.value='active'], [value.value='all']";
const NAMED_ELEMENT = ':not(Identifier[name=/Document$/], ObjectExpression)';
const forBoth = selector =>
  [P_INCLUDE, P_OPTION].map(p => selector.replaceAll('P', p)).join(', ');

// A search, analytics view, preview or lookup, and its resync opt-out.
const TRANSIENT_DOCUMENT =
  '/^(Search\\w*|Autocomplete\\w*|\\w*Analytics|ConvertQuantity|CanConvert|CanDeleteAccount|ResolveShareLink|GetUnitBySymbol|ItemByLookup|RecommendedRecipe)Document$/';
const TRANSIENT_QUERY = `CallExpression[callee.type='Identifier'][callee.name=/^use(Lazy)?Query$/][arguments.0.type='Identifier'][arguments.0.name=${TRANSIENT_DOCUMENT}]`;
const DECLINES_RESYNC =
  "Property[computed=false][key.type='Identifier'][key.name='refetchOn'][value.type='Literal'][value.raw='false']";
const ARM = ':matches(.consequent, .alternate)';

const LOCALIZED_FIELD = '/^localized(Symbol|Name)(Forms)?$/';

const MOCK_REQUEST =
  "ObjectExpression.init > Property[computed=false]:matches([key.name='request'], [key.value='request']) > ObjectExpression.value > Property[computed=false][kind='init']:matches([key.name='query'], [key.value='query'])";

// A property keyed `n`, by name or string.
const KEY = n =>
  `[computed=false]:matches([key.name='${n}'], [key.value='${n}'])`;

// The gutter token read: `….layout.pageGutter`, or `pageGutter` destructured from `….layout`.
const GUTTER_MEMBER = `MemberExpression[computed=false][property.name='pageGutter']:matches([object.type='Identifier'][object.name='layout'], [object.type='MemberExpression'][object.computed=false][object.property.name='layout'])`;
const GUTTER_DESTRUCTURE = `VariableDeclarator[id.type='ObjectPattern']:matches([init.type='Identifier'][init.name='layout'], [init.type='MemberExpression'][init.computed=false][init.property.name='layout'], [init.type='ChainExpression'][init.expression.computed=false][init.expression.property.name='layout']):has(> ObjectPattern:has(> Property[computed=false][key.name='pageGutter']))`;
const GUTTER_READ = `:matches(${GUTTER_MEMBER}, ${GUTTER_DESTRUCTURE})`;

const RISKY_FONT_SIZE = `Property${KEY(
  'fontSize',
)}[kind='init'][method=false][shorthand=false]:matches([value.type='Literal'][value.raw=/^\\d+$/][value.value>=24], :has(MemberExpression[computed=true][property.type='Literal'][property.value=/^[2-9]xl$/]))`;
const OWN_LINE_HEIGHT = `:has(> Property${KEY(
  'lineHeight',
)}[kind='init'][method=false])`;
const LARGE_FONT_MESSAGE =
  "A style whose `fontSize` is 24 or more (a literal, or `fontSize['2xl']` and up) sets its own `lineHeight`. The `Text` atom's default `body` line box is 24px, so larger glyphs are clipped top and bottom: invisible in English, it slices the dots off the ë in \"Përshëndetje\". Prefer `<Text role>`, whose role carries size and leading together.";

const outcomeCall = owner =>
  `CallExpression[callee.type='MemberExpression'][callee.computed=false][callee.optional=false][callee.object.type='Identifier'][callee.object.name='${owner}'][callee.property.name=/^(error|success|warning)$/]`;
// A statement that is the call, awaited, voided, or both (await first).
const outcomeStatement = call =>
  `ExpressionStatement:matches(:has(> ${call}), :has(> AwaitExpression:has(> ${call})), :has(> UnaryExpression[operator='void']:has(> ${call})), :has(> AwaitExpression:has(> UnaryExpression[operator='void']:has(> ${call}))))`;

const SCAFFOLD = `JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^(Screen|SubScreen|FormScreen|PaginatedHistoryScreen|CollapsingHeroDetail|AuthWrapper|OnboardingStepScaffold)$/]`;
const SHEET = `JSXOpeningElement[name.type='JSXIdentifier'][name.name='Sheet']`;
// A list or scroll view, by tag, unless it scrolls sideways.
const SCROLLABLE_TAG = '/(FlashList|FlatList|SectionList|ScrollView)$/';
const VERTICAL_SCROLLABLE = `JSXOpeningElement:matches([name.type='JSXIdentifier'][name.name=${SCROLLABLE_TAG}], [name.type='JSXMemberExpression'][name.property.name=${SCROLLABLE_TAG}]):not(:has(> JSXAttribute[name.name='horizontal']:not([value.expression.value=false])))`;
const EL = n =>
  `JSXElement[openingElement.name.type='JSXIdentifier'][openingElement.name.name='${n}']`;
const memberOf = (obj, prop) =>
  `MemberExpression[computed=false][property.name='${prop}']:matches([object.type='Identifier'][object.name=/${obj}$/], [object.type='MemberExpression'][object.property.name=/${obj}$/])`;
const perfProp = name =>
  `JSXAttribute[name.name='${name}'][value.type='JSXExpressionContainer'][value.expression.type='MemberExpression'][value.expression.computed=false][value.expression.object.type='Identifier'][value.expression.object.name='perfCallbacks'][value.expression.property.name='${name}']`;
const FLASH_PERF_CALL = `CallExpression:matches([callee.type='Identifier'][callee.name='useFlashListPerformance'], [callee.type='MemberExpression'][callee.computed=false][callee.property.name='useFlashListPerformance'])`;
const ROW_PRIMITIVE = `Property[computed=false]:matches([key.name=/^(rowSurface|rowContent)$/], [key.value=/^(rowSurface|rowContent)$/]) > ObjectExpression`;
const builtOn = (component, local) =>
  `VariableDeclarator[id.name='${component}']:not([init.type='CallExpression'][init.arguments.0.type='Identifier'][init.arguments.0.name='${local}']):not([init.type='Identifier'][init.name='${local}']), Program:not(:has(VariableDeclarator[id.name='${component}']))`;
const boundOnlyTo = (local, source) =>
  `:matches(ImportSpecifier, ImportDefaultSpecifier, ImportNamespaceSpecifier)[local.name='${local}']:not(ImportDeclaration[source.value='${source}'] > ImportSpecifier[imported.name='RefreshControl']), :matches(VariableDeclarator, FunctionDeclaration, ClassDeclaration)[id.name='${local}']`;

// Tests type a hand-built mock by its operation; `__mocks__` and `__perf__`
// take the production list, so the entry is in both.
const BARE_MOCKED_RESPONSE = {
  id: 'bareMockedResponse',
  selector: `VariableDeclarator[id.typeAnnotation.typeAnnotation.type='TSTypeReference'][id.typeAnnotation.typeAnnotation.typeName.type='Identifier'][id.typeAnnotation.typeAnnotation.typeName.name='MockedResponse']:not([id.typeAnnotation.typeAnnotation.typeArguments]) > ${MOCK_REQUEST}`,
  message:
    'Type a hand-built mock by its operation: `MockFor<typeof XDocument>` from __tests__/helpers/apolloMockProvider, or build it with `recordMock`. A bare `MockedResponse` defaults its data to `Record<string, unknown>`, so a field, union member or enum value the operation cannot return compiles.',
};

// A `Controller`'s inline render, and the inputs in it that take its field's
// ref: a named text input (`DynamicFormFields`' bare `Input` is any registered
// component, handed its ref in a spread), and an inline autocomplete (a modal
// one is a button).
const CONTROLLER_RENDER =
  "JSXElement[openingElement.name.type='JSXIdentifier'][openingElement.name.name='Controller'] > JSXOpeningElement > JSXAttribute[name.name='render'] > JSXExpressionContainer > :matches(ArrowFunctionExpression, FunctionExpression)";
const FOCUSABLE_INPUT =
  "JSXOpeningElement[name.type='JSXIdentifier'][name.name=/.(Input|TextArea|Counter)$/]";
const INLINE_AUTOCOMPLETE =
  "JSXOpeningElement[name.type='JSXIdentifier'][name.name=/(InlineAutocomplete|AutocompleteField)$/]:not(:has(> JSXAttribute[name.name='variant'][value.value='modal']))";

// A metric call, and the arms of a branch only a dev build runs: `__DEV__`, or
// an `&&` holding it as an operand, two levels deep.
const METRIC_CALL =
  "CallExpression[callee.type='MemberExpression'][callee.computed=false][callee.object.type='Identifier'][callee.object.name='Telemetry'][callee.property.name=/^(increment|gauge|histogram)$/]";
const DEV = "Identifier[name='__DEV__']";
const DEV_ONLY = `:matches(${DEV}, LogicalExpression[operator='&&']:has(> ${DEV}), LogicalExpression[operator='&&']:has(> LogicalExpression[operator='&&']:has(> ${DEV})))`;
const RELEASE_ONLY = `UnaryExpression[operator='!']:has(> ${DEV_ONLY})`;
const BRANCH = ':matches(IfStatement, ConditionalExpression)';
const devArm = (parent, field) =>
  `${parent} > ${METRIC_CALL}.${field}, ${parent} > .${field} ${METRIC_CALL}`;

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
    id: 'hitSlopProp',
    selector: "JSXAttribute[name.name='hitSlop']",
    message:
      "Lay the touch target out instead: a box at `theme.sizes.touchTarget.min`, pulled by its slack with a negative margin (`IconButton` `pulled`). Android never delivers a touch past the parent's bounds, so `hitSlop` reaching past it is dead.",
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
      'Define the scheduleOnRN callback on the RN runtime (component or module scope) and pass it by reference. A function written inside a worklet is created on the UI runtime, and react-native-worklets 0.14 throws for it: "Locally defined function passed to scheduleOnRN".',
  },
  {
    id: 'scheduleOnRNTooManyArguments',
    selector: 'CallExpression[callee.name="scheduleOnRN"][arguments.2]',
    message:
      "Pass scheduleOnRN the function and at most one argument. That limit is this project's choice, not the library's: react-native-worklets serialises objects, arrays, Map, Set and functions too. Pass what the callback needs as one value, or capture it in the RN-scope closure that defines the callback.",
  },
  {
    id: 'rnTouchableInSwipeable',
    selector:
      'JSXElement[openingElement.name.name=/^(SwipeableItem|ReanimatedSwipeable)$/] JSXElement[openingElement.name.name=/^(AppPressable|PressableScale|TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback|TouchableNativeFeedback)$/]',
    message:
      "Interactive controls inside a Swipeable must use `GesturePressable` (`#components/atoms/GesturePressable`), not AppPressable/PressableScale/Touchable*. RN touchables don't coordinate with RNGH's gesture arena — they block the swipe or double-fire the row's onPress.",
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
      ':matches(ObjectExpression > SpreadElement > MemberExpression, ObjectExpression > SpreadElement > CallExpression > MemberExpression.callee)[object.name=/^(styles|variantStyles\\d*)$/]',
    message:
      'Never object-spread a `styles.*` entry — Unistyles loses the order its styles apply in, so an override is unpredictable. Merge in an array, which keeps it: `style={[styles.row, styles.active, { opacity }]}`.',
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
      'Do not read a refresh from `NetworkStatus.refetch`: every resync (foreground, API reachable, socket reconnect, queue drained) refetches too, so a spinner or busy state shows for a refresh nobody asked for. Let the refresh hold its own flag: `usePullToRefresh(refetch)` from #hooks/app/usePullToRefresh, which also says when it failed.',
  },
  {
    id: 'sqlString',
    selector:
      'Literal[value=/^\\s*(SELECT|INSERT|UPDATE|DELETE|WITH|PRAGMA|CREATE|DROP|ALTER)\\s/], TemplateLiteral[quasis.0.value.raw=/^\\s*(SELECT|INSERT|UPDATE|DELETE|WITH|PRAGMA|CREATE|DROP|ALTER)\\s/]',
    message:
      'Query rows through Drizzle: `rowDb(store)` over the generated query tables (`*Rows` in a `*Rows.generated.ts`), or `edit.select(rows, where)` inside a write. A SQL string names tables and columns nothing checks until a device runs it. Only the replica kernel (`src/replica/`, the feed engine, the database port) writes SQL.',
  },
  {
    id: 'inactiveBehaviorOutsideHome',
    selector:
      "Property:matches([key.name='inactiveBehavior'], [key.value='inactiveBehavior']):not(CallExpression[callee.name='createBottomTabNavigator'] > ObjectExpression > Property[key.name='screenOptions'] > TSSatisfiesExpression > ObjectExpression > Property, Property[key.name='Home'] > CallExpression[callee.name='createNativeStackScreen'] > TSSatisfiesExpression > ObjectExpression > Property[key.name='options'] > ObjectExpression > Property)",
    message:
      "Only HomeTabs' `screenOptions` and the root `Home` screen set `inactiveBehavior`, each under its `satisfies`; every other navigator and screen keeps React Navigation's default `'pause'`. `'none'` keeps a blurred subtree mounted and subscribed, so its watchers re-render on writes nobody sees (docs/architecture.md § Navigation).",
  },
  {
    id: 'recipeDetailLink',
    selector:
      "Property[key.name='RecipeDetail'] > CallExpression[callee.name='createNativeStackScreen'] > ObjectExpression > Property[key.name='linking']:not([value.raw='null'])",
    message:
      "RecipeDetail takes no link: an external recipe opens it with no id (`toRecipeDetail({ catalog })`), and a path would let a URL open it with none. An emailed recipe link is RecipeLink's (`recipes/:recipeId`).",
  },
  {
    id: 'edgeToEdgeLayoutUse',
    // One report per import: a shorthand import's local name is its own node.
    selector:
      "Identifier[name='edgeToEdgeScreenLayout']:not(ImportSpecifier[imported.name='edgeToEdgeScreenLayout'] > .local)",
    message:
      '`edgeToEdgeScreenLayout` drops the top inset for a hero screen whose header draws under the status bar; a screen that drops it by accident looks the same. Use `topInsetScreenLayout`, or add the file to the hero-screen override in eslint/project.js so the opt-out is reviewed.',
  },
  {
    id: 'navigatorLayoutUse',
    // One report per import: a shorthand import's local name is its own node.
    selector:
      "Identifier[name='navigatorScreenLayout']:not(ImportSpecifier[imported.name='navigatorScreenLayout'] > .local)",
    message:
      '`navigatorScreenLayout` is for a screen that IS a navigator, which insets inside its own stack; on a plain screen the top inset is lost. Use `topInsetScreenLayout`, or add the file to the navigator-layout override in eslint/project.js.',
  },
  {
    id: 'alertCarriesNews',
    selector: `${ALERT} > ${TRANSLATE}${HEAD} > Literal:first-child[value=${NEWS}], ${ALERT} > ${HEAD} ${TRANSLATE} > Literal:first-child[value=${NEWS}]`,
    message:
      'An alert reports a failure or asks a question; news (success, done, copied, sent, updated) is a toast: toastService.success.',
  },
  {
    id: 'moduleLevelProse',
    selector: `${MODULE_CONST} ${COPY_PROPERTY} > Literal.value[value=${PROSE}], ${MODULE_CONST} ${COPY_PROPERTY} > TemplateLiteral.value[expressions.length=0][quasis.0.value.cooked=${PROSE}]`,
    message:
      'Copy in a module-level table never translates: store the key and resolve it with t() where it renders.',
  },
  {
    id: 'moduleLevelTranslate',
    selector:
      ':matches(Program > VariableDeclaration, Program > ExportNamedDeclaration > VariableDeclaration) > VariableDeclarator CallExpression[callee.name=/^(t|tGlobal)$/]:not(:function CallExpression)',
    message:
      't() at module load runs once, before the language is known: store the key and resolve it where it renders.',
  },
  {
    id: 'getI18nCall',
    selector: "CallExpression[callee.name='getI18n']",
    message:
      "Translate with t from #i18n; the i18next instance is src/i18n's own.",
  },
  {
    id: 'typedAmountNumber',
    selector: `Program:has(${KEYPAD}) CallExpression[callee.name='Number'], CallExpression[callee.name='Number'] > Identifier:first-child[name=${AMOUNT}], CallExpression[callee.name='Number'] > :first-child Identifier[name=${AMOUNT}]`,
    message:
      'Number() reads a comma decimal as NaN; parse typed amounts with parseDecimalInput.',
  },
  {
    id: 'quantityKeypad',
    selector: "Literal[value='numbers-and-punctuation']",
    message:
      'Type a quantity in QuantityTextInput, which opens the device’s quantity keypad: React Native maps numbers-and-punctuation on iOS only, and Android opens the full keyboard for it.',
  },
  {
    id: 'rawPersist',
    selector:
      "CallExpression[callee.name='require'][arguments.0.value='zustand/middleware'], ImportExpression[source.value='zustand/middleware'], CallExpression[callee.property.name='setOptions'][callee.object.property.name='persist'] > ObjectExpression > Property[key.name='name']",
    message:
      "Persist a store with `persistStore` from '#store/persistedStores', imported statically, and name it once. Its `name` must be a key a session end deletes (`SESSION_SCOPED_PERSISTED`) or one kept on purpose (`KeptPersistedKey`); zustand's `persist` reached another way, or a name changed after creation, can leave the previous person's data on a shared device.",
  },
  {
    id: 'oneShotNetworkOnly',
    selector:
      "Program:has(CallExpression[callee.property.name='query'] > ObjectExpression.arguments) Property[key.name='fetchPolicy'][value.value='network-only']",
    message:
      "A one-shot `client.query` reads the cache first (`APOLLO_DEFAULT_OPTIONS`), so it answers from a warm cache offline. Leave `fetchPolicy` out. A read whose point is the server's answer is named, with why, in the `oneShotNetworkOnly` allow in eslint/project.js.",
  },
  {
    id: 'setFailureHandler',
    selector:
      "CallExpression[callee.property.name='setFailureHandler'], CallExpression[callee.name='setFailureHandler']",
    message:
      "Only `registerQueueFailureHandler` in #apollo/offlineQueue/queueFailureHandler sets the queue's failure handler. `setFailureHandler` is last-write-wins and effects run after imports, so a second registration silently replaces (or is replaced by) the one that withdraws a refused change and keeps it in Changes not saved. Extend `handleQueueFailure` instead.",
  },
  {
    id: 'controllerInputWithoutRef',
    selector: [
      `${CONTROLLER_RENDER} ${FOCUSABLE_INPUT}:not(:has(> JSXAttribute[name.name='ref']))`,
      `${CONTROLLER_RENDER} ${INLINE_AUTOCOMPLETE}:not(:has(> JSXAttribute[name.name='chaining']:has(Identifier[name='inputRef'])))`,
    ].join(', '),
    message:
      'A `Controller`\'s input takes the field\'s ref: `ref={field.ref}` on a text input, `chaining={{ inputRef: field.ref }}` on an inline autocomplete (a `variant="modal"` one is a button). react-hook-form focuses the first field in error through that ref, and the keyboard-aware scroller brings it into view; an input without it leaves the person under a message they may not see.',
  },
  {
    id: 'formMessageTiming',
    selector:
      "CallExpression[callee.name='useForm'] > ObjectExpression > Property[key.name=/^(mode|reValidateMode)$/], Property[key.name='shouldValidate'][value.value=true]",
    message:
      'Every form shows its messages at the same moment: none before Save, then each field is checked again as it changes. That is react-hook-form’s default, so state no `mode`, and pass `shouldValidate: isSubmitted` where a value is written by hand. docs/ui-layer.md § Forms & validation.',
  },
  {
    id: 'devGatedMetric',
    selector: [
      devArm(`${BRANCH}:has(> ${DEV_ONLY}.test)`, 'consequent'),
      devArm(`${BRANCH}:has(> ${RELEASE_ONLY}.test)`, 'alternate'),
      devArm(
        `LogicalExpression[operator='&&']:has(> ${DEV_ONLY}.left)`,
        'right',
      ),
    ].join(', '),
    message:
      'A metric in a `__DEV__` branch is stripped from the release build, so its series exists and stays empty, and an empty panel reads as "no problem" rather than "not measured". Emit it in every build and limit its volume with `enabled` / `sampleRate`; only a breadcrumb (`logger.debug`, `console.*`) stays behind `__DEV__`. docs/telemetry-setup.md.',
  },
  {
    id: 'markHomeAsDefaultSender',
    selector: [
      'CallExpression[callee.name=/^(useMutation|useLocalWrite)$/][arguments.0.name=/^(MarkHomeAsDefaultDocument|markHomeAsDefaultWrite)$/]',
      "CallExpression[callee.name='sendLocalWrite'][arguments.1.name='markHomeAsDefaultWrite']",
      "CallExpression[callee.name='defineRowWrite'][arguments.0.name='MarkHomeAsDefaultDocument']:not(VariableDeclarator[id.name='markHomeAsDefaultWrite'] > CallExpression)",
    ].join(', '),
    message:
      "Move the account's default home with `markAsDefault` from #features/home/hooks/useMarkHomeAsDefault, the one sender of `MarkHomeAsDefault`, through its one binding `markHomeAsDefaultWrite`: only that local write queues offline and moves the account default the homes read, so a second sender drifts from it.",
  },
  {
    id: 'refetchByName',
    selector: [
      "CallExpression[callee.property.name='refetchQueries'][arguments.0.type!='ObjectExpression']",
      forBoth(`P:not(${ALLOWED_VALUE})`),
      forBoth(`P > ArrayExpression > ${NAMED_ELEMENT}`),
      forBoth(
        `P > :matches(ConditionalExpression, ArrowFunctionExpression) > ArrayExpression > ${NAMED_ELEMENT}`,
      ),
      forBoth(
        "P > ConditionalExpression:not([consequent.type='ArrayExpression'], [consequent.value='active'], [consequent.value='all'])",
      ),
      forBoth(
        "P > ConditionalExpression:not([alternate.type='ArrayExpression'], [alternate.value='active'], [alternate.value='all'])",
      ),
      forBoth(
        "P > ArrowFunctionExpression:not([body.type='ArrayExpression'], [body.type='ConditionalExpression'])",
      ),
    ].join(', '),
    message:
      "Refetch a query by name only through `refetchByName` (#apollo/utils/refetchByName), whose names are the generated `QueryName`: Apollo matches nothing for a name no query has, with no error outside development, so a renamed query would leave its screen unrefreshed. Otherwise pass the document, `{ query }`, or 'active' / 'all'.",
  },
  {
    id: 'rawConnectivity',
    selector: [
      "Identifier[name='useIsOnline']",
      "MemberExpression[computed=false][property.name='isOnline']",
      "ObjectPattern > Property[computed=false][key.name='isOnline']",
    ].join(', '),
    message:
      'Ask whether the API is unavailable: `useIsApiUnavailable` from #store/useAppStore (`isApiUnavailable` from #store/networkAccessors outside React). Raw `isOnline` reads as online through an API outage on working Wi-Fi; only the transport beneath that decision reads it.',
  },
  {
    id: 'fetchMore',
    selector: [
      'Identifier[name=/\\bfetchMore\\b/]',
      'JSXIdentifier[name=/\\bfetchMore\\b/]',
      'Literal[raw=/\\bfetchMore\\b/]',
      'TemplateElement[value.raw=/\\bfetchMore\\b/]',
      'JSXText[raw=/\\bfetchMore\\b/]',
    ].join(', '),
    message:
      "Ask for a page through the list's `fetchPage`, beside its watcher. A `fetchMore` runs on the watcher, and Apollo delivers it no cache change until that ends, so a tick made while a page loads does not show.",
  },
  {
    id: 'transientQueryResync',
    selector: [
      // No options, or options that are not written at the call.
      `${TRANSIENT_QUERY}[arguments.1.type!=/^(ObjectExpression|ConditionalExpression)$/]`,
      `${TRANSIENT_QUERY} > ObjectExpression.arguments:not(:has(> ${DECLINES_RESYNC}))`,
      // `cond ? {…} : skipToken`: each object arm declines, and one arm is an object.
      `${TRANSIENT_QUERY} > ConditionalExpression.arguments > ObjectExpression${ARM}:not(:has(> ${DECLINES_RESYNC}))`,
      `${TRANSIENT_QUERY} > ConditionalExpression.arguments:not(:has(> ObjectExpression${ARM}))`,
      // A nested conditional: one level is what the rule reads.
      `${TRANSIENT_QUERY} > ConditionalExpression.arguments > ConditionalExpression${ARM}`,
    ].join(', '),
    message:
      "A search, analytics view, preview or lookup declines the client's resync: write `refetchOn: false` in its options object (in each object arm of `cond ? {…} : skipToken`). Resync re-requests every active watcher on foreground, API reachability and socket reconnect, and a search re-run then answers a question nobody is asking.",
  },
  {
    id: 'useMutationOnError',
    selector:
      "CallExpression[callee.type='Identifier'][callee.name='useMutation'] > ObjectExpression.arguments > Property[computed=false][key.type='Identifier'][key.name='onError']",
    message:
      'Settle the write with `settleMutation` from #apollo/utils/settleMutation (`applied | queued | failed`). A `useMutation` `onError` sees only a thrown failure, never a refusal resolved as data.',
  },
  {
    id: 'unwrapPayload',
    selector:
      "CallExpression[callee.type='Identifier'][callee.name='unwrapPayload']",
    message:
      'Settle the write with `settleMutation` from #apollo/utils/settleMutation and narrow with `appliedPayload(data)` from #apollo/utils/mutationPayload. `unwrapPayload` turns a refusal into a throw its caller reports by a path of its own.',
  },
  {
    id: 'localizedUnitField',
    selector: [
      `MemberExpression[computed=false][property.name=${LOCALIZED_FIELD}]`,
      `ObjectPattern > Property[computed=false][key.name=${LOCALIZED_FIELD}]`,
      `ObjectPattern > RestElement > Identifier.argument[name=${LOCALIZED_FIELD}]`,
      `ArrayPattern > Identifier[name=${LOCALIZED_FIELD}]`,
      `ArrayPattern > AssignmentPattern > Identifier.left[name=${LOCALIZED_FIELD}]`,
      `ArrayPattern > RestElement > Identifier.argument[name=${LOCALIZED_FIELD}]`,
    ].join(', '),
    message:
      "Match, merge, convert or check a unit by its id, `symbol` or `name`. Its localized fields are what it reads as on screen and differ by the reader's language; only the label helper (#utils/formatQuantity) and the typed-unit search read them.",
  },
  BARE_MOCKED_RESPONSE,
  {
    id: 'largeFontSizeWithoutLeading',
    selector: `ObjectExpression:has(> ${RISKY_FONT_SIZE}):not(${OWN_LINE_HEIGHT})`,
    message: LARGE_FONT_MESSAGE,
  },
  {
    id: 'listUnderControlsTakesLeadIn',
    selector: `Program:has(JSXOpeningElement[name.type='JSXIdentifier'][name.name='ListWithControls']) CallExpression[callee.type='Identifier'][callee.name='useScreenListInset']:not(:has(> ObjectExpression:first-child:has(Property${KEY(
      'belowControls',
    )}[value.type='Literal'][value.value=true])))`,
    message:
      'A list under `ListWithControls` takes no lead-in of its own: the controls hold the gap to its rows, fixed. Pass `useScreenListInset({ belowControls: true })`.',
  },
  {
    id: 'outcomeHapticBesideToast',
    selector: `:matches(BlockStatement, StaticBlock, Program):has(> ${outcomeStatement(
      outcomeCall('HapticService'),
    )}):has(> ${outcomeStatement(outcomeCall('toastService'))})`,
    message:
      "The toast host (`Toast.tsx`) fires the outcome haptic for every `toastService.success/error/warning`, so a caller firing `HapticService.<outcome>()` beside one buzzes twice for one outcome. Drop the caller's haptic. A haptic BEFORE an action (a selection on tap, a warning as a delete starts) is a different thing.",
  },
  {
    id: 'pageGutterRead',
    selector: `${GUTTER_MEMBER}, ${GUTTER_DESTRUCTURE}`,
    message:
      'Only a page container reads `theme.layout.pageGutter`: the scaffold (`gutter="page"` on `Screen` / `Sheet`), a list that owns its content inset, `ListWithControls`, or a deliberate negation. Content inside one carries no edge inset of its own. A new page container joins the gutter authors in eslint/project.js with its reason.',
  },
  {
    id: 'listSheetSkipsGutter',
    selector: `Program:has(${SHEET}:has(> JSXAttribute[name.name='mode'][value.type='Literal'][value.value='list'])):not(:has(${GUTTER_READ}))`,
    message:
      'A `<Sheet mode="list">` host insets its header and its list\'s content with `theme.layout.pageGutter`: `Sheet` gives a list\'s content no gutter, so the whole width scrolls the list rather than dragging the sheet.',
  },
  {
    id: 'chipScrollRowHostFlush',
    selector: `Program:has(JSXOpeningElement[name.type='JSXIdentifier'][name.name='ChipScrollRow']):not(:has(:matches(MemberExpression[computed=false][optional=false][property.name='pageGutter']:matches([object.type='Identifier'][object.name=/layout$/], [object.type='MemberExpression'][object.computed=false][object.optional=false][object.property.name=/layout$/]), JSXAttribute[name.name='gutter'][value.type='Literal'][value.value='page'], MemberExpression[computed=false][optional=false][property.name=/^gutter/]:matches([object.type='Identifier'][object.name=/[sS]tyles\\d*$/], [object.type='MemberExpression'][object.computed=false][object.optional=false][object.property.name=/[sS]tyles\\d*$/]))))`,
    message:
      '`ChipScrollRow` carries no inset of its own, so its host supplies one: a `gutter="page"` scaffold, a `styles.gutter` wrapper, or a view padded with `theme.layout.pageGutter`. A host already inside a padded container is listed in eslint/project.js with that container.',
  },
  {
    id: 'skeletonListFlush',
    selector: `Program:has(:matches(Identifier[name=/Skeleton/], JSXIdentifier[name=/Skeleton/], Literal[value=/Skeleton/], TemplateElement[value.raw=/Skeleton/])):has(CallExpression[callee.type='MemberExpression'][callee.computed=false][callee.object.name='Array'][callee.property.name='from']:has(> ObjectExpression:first-child:has(> Property:first-child[computed=false][key.name='length']))):not(:has(${GUTTER_READ}))`,
    message:
      'A run of skeleton rows insets itself with `theme.layout.pageGutter`: a `RowCard` row carries no horizontal inset, so a skeleton list beside the real list lands flush to the screen edge. One already inside a padded container is listed in eslint/project.js with that container.',
  },
  {
    id: 'sheetHidesCard',
    selector: `Program:has(${SHEET}) ObjectExpression:not(:matches(ObjectExpression, BlockStatement, ArrayExpression, JSXElement, ClassBody, TSTypeLiteral) ObjectExpression) > Property > ObjectExpression.value:has(Property[computed=false][key.name='backgroundColor'][value.type='MemberExpression'][value.computed=false][value.property.name='surface'][value.object.type='MemberExpression'][value.object.property.name='colors'][value.object.object.type='Identifier'][value.object.object.name='theme']):not(:has(:matches(Identifier[name=/^border(Width|Color)$/], Literal[value=/\\bborder(Width|Color)\\b/])))`,
    message:
      'A sheet is `theme.colors.surface`, so a card in it filled with the same colour and drawing no edge cannot be seen, and its padding reads as content set in off the gutter. Give it an edge (`borderWidth` + `borderColor`), another fill, or no card.',
  },
  {
    id: 'sheetNestsScrollable',
    selector: `Program:has(${SHEET}:not(:has(> JSXAttribute[name.name='mode'][value.type='Literal'][value.value='list']))) ${VERTICAL_SCROLLABLE}`,
    message:
      'A `view` or `form` `Sheet` scrolls its content in one gorhom scroll view, which bounds no height: a vertical list or scroll view inside it takes the height of its own content and is never scrolled, and a content-sized sheet reads two heights. A sheet whose content scrolls itself is `<Sheet mode="list">`, which hands that child the modal\'s height.',
  },
  {
    id: 'handRolledSafeArea',
    selector: `:matches(Identifier, JSXIdentifier)[name=/SafeAreaView$/], Literal[value=/SafeAreaView\\b/], TemplateElement[value.raw=/SafeAreaView\\b/]`,
    message:
      'No `SafeAreaView`: the navigator applies the top inset and the scaffold the rest, and a bare one insets all four sides. Build the screen on `Screen` or a preset over it (`SubScreen`, `FormScreen`, …). docs/ui-layer.md.',
  },
  {
    id: 'plainBackOnScreen',
    selector: `JSXOpeningElement[name.type='JSXIdentifier'][name.name='Screen'] > JSXAttribute[name.name='header'] > JSXExpressionContainer > ObjectExpression > Property[computed=false][key.name='back'][kind='init'][method=false]:matches([value.type='Identifier'][value.name='goBack'], [value.type='ArrowFunctionExpression'][value.async=false][value.params.length=0]:not([value.returnType]):not([value.typeParameters])[value.body.type='CallExpression'][value.body.optional=false][value.body.arguments.length=0]:matches([value.body.callee.type='Identifier'][value.body.callee.name='goBack'], [value.body.callee.type='MemberExpression'][value.body.callee.computed=false][value.body.callee.optional=false][value.body.callee.object.type='Identifier'][value.body.callee.object.name='navigation'][value.body.callee.property.name='goBack']))`,
    message:
      '`<Screen header={{ back: goBack }}>` is `SubScreen` spelled by hand: render `SubScreen`. A back that does something else (sign out, close a stack) stays on `Screen`.',
  },
  {
    id: 'gutterOffWithoutList',
    selector: `JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^(Screen|SubScreen)$/]:has(> JSXAttribute[name.name='gutter'][value.type='Literal'][value.value='none']):not(:has(> JSXAttribute[name.name='scroll'][value.type='Literal'][value.value='list']))`,
    message:
      '`gutter="none"` is for a `scroll="list"` screen, whose list owns its content inset. A screen that does not render a list takes the page gutter.',
  },
  {
    id: 'toastProviderWraps',
    selector: `JSXOpeningElement[name.type='JSXIdentifier'][name.name='ToastProvider'][selfClosing=false]`,
    message:
      "Mount `ToastProvider` as a leaf, `<ToastProvider />`, after `GlobalBackdrop`: wrapping the tree puts the toast under every screen header, and iOS 26's liquid glass composites above it.",
  },
  {
    id: 'flashListHalfWired',
    selector: `Program:has(${FLASH_PERF_CALL}):not(:has(${perfProp(
      'CellRendererComponent',
    )})), Program:has(${FLASH_PERF_CALL}):not(:has(${perfProp(
      'onCommitLayoutEffect',
    )}))`,
    message:
      'A list that calls `useFlashListPerformance` hands its FlashList BOTH `CellRendererComponent={perfCallbacks.CellRendererComponent}` and `onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect}`: without the renderer no blank cell is counted, and without the commit callback `app_fully_drawn_ms` never fires for a launch that lands there. docs/flashlist-performance-analysis.md.',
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
      "A field policy's `merge` runs before the rows of the same answer are stored, so `readField('id', row)` is undefined for a row that selects its parent, and the row is dropped. Read the id from the reference: `readEdgeNodeId` in src/apollo/cacheFieldPolicies.ts (__tests__/apollo/normalizedRowMerge.library.test.ts).",
  },
];

// The session path, which a queued replay traverses (`eslint/project.js`
// scopes it to refreshToken.ts and authLink.ts).
const SESSION_PATH_SYNTAX = [
  {
    id: 'bareSessionError',
    selector: "NewExpression[callee.name='Error']",
    message:
      "Throw a `SessionError` (#apollo/utils/sessionError) with the code the failure is, or `RefreshRejectedError` with the server's. The offline queue decides park-vs-withdraw from the CODE: a bare `Error` on the session path classifies `unknown` and withdraws the queued write, so the person's offline change is lost. Any construction counts, not only `throw`: `observer.error(new Error(…))` reaches a waiting replay the same way.",
  },
];

// The app's entry point. Metro hoists every import above the statements, so
// the order of the imports is the order the modules evaluate in.
const ENTRY_POINT_ORDER = [
  './src/services/performance/startupClock',
  './src/services/performance/armStartupProfiling',
  'react-native-get-random-values',
  './src/app/installNativePlatform',
  './src/store/persistedStores',
];
const ENTRY_IMPORT = 'Program > ImportDeclaration';
/** An import with at least `n` imports before it. */
const importAfter = n =>
  [ENTRY_IMPORT, ...Array(n).fill('ImportDeclaration')].join(' ~ ');
/** The `k`-th import, 1-based, counting imports only. */
const nthImport = k => `${importAfter(k - 1)}:not(${importAfter(k)})`;

const ENTRY_POINT_SYNTAX = [
  {
    id: 'entryImportOrder',
    selector: [
      ...ENTRY_POINT_ORDER.map(
        (source, i) => `${nthImport(i + 1)}[source.value!='${source}']`,
      ),
      ...ENTRY_POINT_ORDER.map(
        source =>
          `Program:not(:has(ImportDeclaration[source.value='${source}']))`,
      ),
    ].join(', '),
    message:
      "index.js imports these first, in this order: the startup clock, the startup profiler, react-native-get-random-values, './src/app/installNativePlatform', then './src/store/persistedStores'. The platform is installed before anything that runs the core, and the stores hydrate before a headless entry can load one. Metro hoists imports above statements, so only the order of the imports counts. docs/architecture.md § Platform ports.",
  },
  {
    id: 'entryFirstStatement',
    selector:
      "Program > :not(ImportDeclaration):not(:not(ImportDeclaration) ~ *):not(ExpressionStatement[expression.type='CallExpression'][expression.callee.name='startPersistedStores'][expression.arguments.length=0])",
    message:
      'The first statement of index.js is `startPersistedStores();`. Metro hoists every import above it, so it runs once the platform is installed and before a headless entry (a push, a notification event) loads a store. docs/architecture.md § Platform ports.',
  },
];

// The page-gutter authors: they read `theme.layout.pageGutter` (`allow:
// ['pageGutterRead']`), so each must keep reading it and never zero it.
const GUTTER_AUTHOR_SYNTAX = [
  {
    id: 'gutterAuthorStoppedReading',
    selector: `Program:not(:has(${GUTTER_READ}))`,
    message:
      'This file is listed as a page-gutter author in eslint/project.js but reads no `theme.layout.pageGutter`. Drop it from the list.',
  },
  {
    id: 'gutterAuthorZeroesGutter',
    selector: `Property[computed=false][key.name=/^(padding|margin)Horizontal$/][value.type='Literal'][value.raw=/^0(?!\\w)/]`,
    message:
      'A page container that zeroes its own horizontal inset opts out of the gutter it is responsible for, and its content goes flush to the screen edge. Keep `theme.layout.pageGutter`.',
  },
];

// src/styles/commonStyles.ts: the row primitives.
const ROW_PRIMITIVE_SYNTAX = [
  {
    id: 'rowPrimitiveDrawsCard',
    selector: [
      `${ROW_PRIMITIVE} Identifier[name=/^(margin(Bottom|Top|Vertical)?|border(Top|Bottom)?(Left|Right)?Radius|borderWidth)$/]`,
      `${ROW_PRIMITIVE} Identifier[name=/boxShadow/]`,
      `${ROW_PRIMITIVE} Literal[value=/\\bmargin(Bottom|Top|Vertical)?\\b|\\bborder(Top|Bottom)?(Left|Right)?Radius\\b|\\bborderWidth\\b|boxShadow|shadows\\./]`,
      `${ROW_PRIMITIVE} MemberExpression[computed=false]:matches([object.type='Identifier'][object.name=/shadows$/], [object.type='MemberExpression'][object.property.name=/shadows$/])`,
    ].join(', '),
    message:
      "`rowSurface` and `rowContent` draw a row's fill and slots only: its `RowCard` alone draws the corners, shadow, border and the gap to the next row. Card geometry here draws a second card inside the first.",
  },
  {
    id: 'rowWrapperOrClip',
    selector: `Property[computed=false]:matches([key.name=/^(rowWrapper|rowClip)$/], [key.value=/^(rowWrapper|rowClip)$/])`,
    message:
      'A row has no wrapper or clip style of its own: `RowCard` is the card and its clip.',
  },
];

// src/components/atoms/RowCard.tsx: the row shell.
const ROW_CARD_SYNTAX = [
  {
    id: 'rowShellInsetsItself',
    selector: `Property${KEY(
      'card',
    )} > ObjectExpression :matches(Identifier[name=/^(margin|padding)(Horizontal|Left|Right|Start|End)$/], Literal[value=/\\b(margin|padding)(Horizontal|Left|Right|Start|End)\\b/])`,
    message:
      'The row shell takes no horizontal inset: the list that renders the row owns the page gutter, so a row that insets itself is a second author of that edge.',
  },
  {
    id: 'rowCardDrawsNoCard',
    selector: [
      `Program:not(:has(Property${KEY(
        'card',
      )} > ObjectExpression:has(${memberOf('radii', 'xl')})))`,
      `Program:not(:has(Property${KEY(
        'card',
      )} > ObjectExpression:has(${memberOf('shadows', 'card')})))`,
      `Program:not(:has(Property${KEY(
        'card',
      )} > ObjectExpression:has(${memberOf('layout', 'rowGap')})))`,
      `Program:not(:has(Property${KEY(
        'clip',
      )} > ObjectExpression:has(> Property${KEY(
        'overflow',
      )}[value.type='Literal'][value.value='hidden'])))`,
    ].join(', '),
    message:
      "`RowCard` draws every row's card: its `card` style carries `theme.radii.xl`, `theme.shadows.card` and the `theme.layout.rowGap` to the next row, and its `clip` style `overflow: 'hidden'`.",
  },
];

// A feature's screens (`src/features/*/screens/**/*.tsx`, not a `use*.tsx`).
const FEATURE_SCREEN_SYNTAX = [
  {
    id: 'screenRendersNoScaffold',
    selector: `Program:not(:has(${SCAFFOLD}))`,
    message:
      'A screen renders `Screen` or a preset over it (`SubScreen` for a pushed screen, `FormScreen`, `PaginatedHistoryScreen`, `CollapsingHeroDetail`, `AuthWrapper`, `OnboardingStepScaffold`), so its chrome, back control, gutter and insets never move between screens. A screen with no chrome by design is exempted in eslint/project.js with its reason.',
  },
];

// The screens exempted from FEATURE_SCREEN_SYNTAX.
const EXEMPT_SCREEN_SYNTAX = [
  {
    id: 'exemptScreenRendersScaffold',
    selector: `Program:has(${SCAFFOLD})`,
    message:
      'This screen is exempted from the scaffold rule in eslint/project.js but renders a scaffold now. Drop the exemption.',
  },
];

// App.tsx.
const APP_ROOT_SYNTAX = [
  {
    id: 'toastBeforeBackdrop',
    selector: `${EL('ToastProvider')}:not(${EL(
      'GlobalBackdrop',
    )} ~ JSXElement), ${EL('ToastProvider')} ~ ${EL(
      'ToastProvider',
    )}, Program:not(:has(${EL('GlobalBackdrop')} ~ ${EL('ToastProvider')}))`,
    message:
      '`<ToastProvider />` is mounted once, after `GlobalBackdrop`, beside it, so the toast is last in the native order and composites above every screen header, liquid glass included.',
  },
];

// src/components/molecules/Toast.tsx.
const TOAST_HOST_SYNTAX = [
  {
    id: 'toastHostContext',
    selector: `CallExpression:matches([callee.type='Identifier'][callee.name=/createContext$/], [callee.type='MemberExpression'][callee.computed=false][callee.property.name=/createContext$/])`,
    message:
      'The toast host exposes no context: a context would force `ToastProvider` back to wrapping the tree, under every header. Callers reach it through `toastService`.',
  },
];

// src/components/atoms/themedComponents.tsx.
const REFRESH_CONTROL_SYNTAX = [
  {
    id: 'themedRefreshControlBase',
    selector: `${builtOn(
      'ThemedRefreshControl',
      'RefreshControl',
    )}, ${boundOnlyTo('RefreshControl', 'react-native-gesture-handler')}`,
    message:
      "`ThemedRefreshControl` is built on react-native-gesture-handler's `RefreshControl`, imported as `RefreshControl`: RNGH's ScrollView clones `block` into its refresh control, which only a control built by `createNativeWrapper` routes; on React Native's the prop is inert and the spinner hangs mid-list.",
  },
  {
    id: 'plainRefreshControlBase',
    selector: `${builtOn(
      'PlainScrollRefreshControl',
      'RNRefreshControl',
    )}, ${boundOnlyTo('RNRefreshControl', 'react-native')}`,
    message:
      "`PlainScrollRefreshControl` is built on React Native's `RefreshControl`, imported as `RNRefreshControl`: a plain RN scroll host needs it, and RNGH's control throws there.",
  },
];

// QuantityEditSheet.tsx, in place of `largeFontSizeWithoutLeading`: its
// `quantityInput` style is a TextInput's, digits only, with no variant leading.
const QUANTITY_INPUT_SYNTAX = [
  {
    id: 'largeFontSizeWithoutLeadingButQuantityInput',
    selector: `ObjectExpression:not(Property${KEY(
      'quantityInput',
    )} > ObjectExpression):has(> ${RISKY_FONT_SIZE}):not(${OWN_LINE_HEIGHT})`,
    message: LARGE_FONT_MESSAGE,
  },
];

// GraphQL documents, through the graphql-eslint parser: a selector matches the
// document's AST (`OperationDefinition`, `Field`, `InlineFragment`,
// `SelectionSet`, `FragmentSpread`).
// The whole purchase record is the shared fragment's fields, read from it: one
// list, so a field the fragment gains is one every inline reader selects.
const PURCHASE_INFO_FRAGMENT = 'ShoppingListItemPurchaseInfoFragment';
const PURCHASE_INFO_RECORD = parse(
  fs.readFileSync(
    path.join(
      __dirname,
      '..',
      'src/features/shoppingList/graphql/shoppingListFragments.graphql',
    ),
    'utf8',
  ),
).definitions.flatMap(definition =>
  definition.kind === Kind.FRAGMENT_DEFINITION &&
  definition.name.value === PURCHASE_INFO_FRAGMENT
    ? definition.selectionSet.selections.flatMap(selection =>
        selection.kind === Kind.FIELD ? [selection.name.value] : [],
      )
    : [],
);
if (PURCHASE_INFO_RECORD.length === 0) {
  throw new Error(
    `${PURCHASE_INFO_FRAGMENT} defines no fields: the partialPurchaseInfo entry reads the purchase record from it.`,
  );
}
const selectsField = name => `:has(> Field[name.value='${name}'])`;

// A `User` selection, told apart by the field names that return `User` in the
// checked-in schema: the parser carries no types. A name that also returns a
// type with `email` and no `displayName` counts only below a mutation's
// payload, where the other type sits.
const SCHEMA = buildSchema(
  fs.readFileSync(
    path.join(__dirname, '..', 'src/graphql/generated/schema.graphql'),
    'utf8',
  ),
  { assumeValidSDL: true },
);
const composites = Object.values(SCHEMA.getTypeMap()).filter(
  type =>
    (isObjectType(type) || isInterfaceType(type)) &&
    !type.name.startsWith('__'),
);
const carriesEmailUnnamed = type =>
  (isObjectType(type) || isInterfaceType(type)) &&
  'email' in type.getFields() &&
  !('displayName' in type.getFields());
const PAYLOADS = new Set(
  Object.values(SCHEMA.getMutationType()?.getFields() ?? {}).flatMap(field => {
    const type = getNamedType(field.type);
    return isUnionType(type) ? type.getTypes().map(t => t.name) : [type.name];
  }),
);
// The Mutation fields whose result union can answer `ValidationError`, from
// the checked-in schema: the parser carries no types.
const REFUSABLE_BY_FIELD = Object.values(
  SCHEMA.getMutationType()?.getFields() ?? {},
)
  .filter(field => {
    const type = getNamedType(field.type);
    return (
      isUnionType(type) &&
      type.getTypes().some(member => member.name === 'ValidationError')
    );
  })
  .map(field => field.name)
  .sort();
const fieldsNamed = name =>
  composites.flatMap(parent => {
    const field = parent.getFields()[name];
    return field ? [{ parent, type: getNamedType(field.type) }] : [];
  });
const USER_FIELDS = [
  ...new Set(
    composites.flatMap(parent =>
      Object.values(parent.getFields())
        .filter(field => getNamedType(field.type).name === 'User')
        .map(field => field.name),
    ),
  ),
].sort();
const clashesBelowPayload = name =>
  fieldsNamed(name).some(({ type }) => carriesEmailUnnamed(type));
const MUTATION_PAYLOAD_FIELD = [
  "OperationDefinition[operation='mutation'] > SelectionSet > Field > SelectionSet > Field",
  "OperationDefinition[operation='mutation'] > SelectionSet > Field > SelectionSet > InlineFragment > SelectionSet > Field",
].join(', ');
const USER_SELECTION = [
  "FragmentDefinition[typeCondition.name.value='User'] > SelectionSet",
  "InlineFragment[typeCondition.name.value='User'] > SelectionSet",
  `Field[name.value=/^(${USER_FIELDS.filter(
    name => !clashesBelowPayload(name),
  ).join('|')})$/] > SelectionSet`,
  ...USER_FIELDS.filter(clashesBelowPayload).map(name =>
    fieldsNamed(name).every(
      ({ parent, type }) =>
        type.name === 'User' ||
        !carriesEmailUnnamed(type) ||
        PAYLOADS.has(parent.name),
    )
      ? `Field[name.value='${name}']:not(${MUTATION_PAYLOAD_FIELD}) > SelectionSet`
      : `Field[name.value='${name}'] > SelectionSet`,
  ),
];

const PURCHASE_INFO_UNSPREAD = `Field[name.value='purchaseInfo'] > SelectionSet:not(:has(> FragmentSpread[name.value='${PURCHASE_INFO_FRAGMENT}']))`;

const GRAPHQL_SYNTAX = [
  {
    id: 'mutationRootFieldCount',
    selector:
      "OperationDefinition[operation='mutation'] > SelectionSet > Field ~ Field, OperationDefinition[operation='mutation'] > SelectionSet:not(:has(> Field))",
    message:
      'A mutation selects exactly one top-level field, `__typename` included. `appliedPayload` and `settleMutation` (#apollo/utils/mutationPayload) take the payload as the one non-`__typename` entry in `data`; with two they cannot tell which carries the outcome and report the write as queued. Split it into one operation per field.',
  },
  {
    id: 'mutationWithoutErrorArm',
    selector:
      "OperationDefinition[operation='mutation'] > SelectionSet > Field > SelectionSet:has(> InlineFragment[typeCondition]):not(:has(> InlineFragment[typeCondition.name.value=/Error$/]))",
    message:
      'A mutation that selects arms of its result union selects an error arm too: `... on Error { code disposition message }`, or a specific `*Error`. A refusal is a union member, so with no error arm it matches nothing, arrives as an all-but-empty payload, and the client reads the refusal as success.',
  },
  {
    id: 'refusalWithoutDisposition',
    selector:
      "InlineFragment[typeCondition.name.value='Error'] > SelectionSet:not(:has(> Field[name.value='disposition'])), Field[name.value='failure'] > SelectionSet:not(:has(> Field[name.value='disposition']))",
    message:
      'Select `disposition` beside `code` on every `... on Error` arm and every `failure { }`. The offline queue settles a refusal from its `disposition`, so a code newer than this build still settles; without it the refusal reads as final, and a write the server would retry, or one that landed, goes on the Changes not saved list.',
  },
  {
    id: 'mutationWithoutValidationErrorArm',
    selector: `OperationDefinition[operation='mutation'] > SelectionSet > Field[name.value=/^(${REFUSABLE_BY_FIELD.join(
      '|',
    )})$/] > SelectionSet:not(:has(> InlineFragment[typeCondition.name.value='ValidationError']))`,
    message:
      "A mutation whose result union can answer `ValidationError` selects `... on ValidationError { issues { path } }`. `settleMutation` turns the refused field's path into copy from `errors.field.*`; with no arm Apollo drops the name the server sent, and every refusal falls back to the caller's generic string.",
  },
  {
    id: 'validationErrorArmWithoutIssues',
    selector:
      "OperationDefinition[operation='mutation'] > SelectionSet > Field > SelectionSet > InlineFragment[typeCondition.name.value='ValidationError'] > SelectionSet:not(:has(> Field[name.value='issues']:has(> SelectionSet:has(> Field[name.value='path']))))",
    message:
      "A mutation's `... on ValidationError` arm selects `issues { path }`. `settleMutation` turns the refused field's path into copy from `errors.field.*`; a document that omits it drops the name the server sent, and every refusal falls back to the caller's generic string.",
  },
  {
    id: 'priceReadinessOutsidePrompt',
    selector:
      "OperationDefinition:not([operation='query'][name.value='PricePromptReadiness']) Field[name.value='priceReadiness'], FragmentDefinition Field[name.value='priceReadiness']",
    message:
      "Only the price prompt's own read of the shown list, `query PricePromptReadiness`, selects `ShoppingList.priceReadiness`, directly. It costs the API about ten reads per list, unbatched; a list or feed read carrying it multiplies that, and a write returning it lets a write waiting offline set off the prompt (`usePricePrompt`).",
  },
  {
    id: 'partialPurchaseInfo',
    selector: [
      `${PURCHASE_INFO_UNSPREAD}:not(:has(> Field))`,
      `${PURCHASE_INFO_UNSPREAD}:has(> Field[name.value!='isPurchased'])` +
        `:not(${PURCHASE_INFO_RECORD.map(selectsField).join('')})` +
        `:not(${selectsField('isPurchased')}${selectsField(
          'movedToPantryAt',
        )}:not(:has(> Field[name.value!=/^(isPurchased|movedToPantryAt)$/])))`,
    ].join(', '),
    message:
      "Select `purchaseInfo` whole — `...ShoppingListItemPurchaseInfoFragment`, or all of its fields — or `{ isPurchased }` alone, or exactly `{ isPurchased movedToPantryAt }`. The cache's merge for `ShoppingListItemPurchaseInfo` clears every field a write omits when `isPurchased` changes, so a partial selection erases the quantity, date, price or purchaser it leaves out.",
  },
  {
    id: 'personWithoutDisplayName',
    selector: USER_SELECTION.map(
      selection =>
        `${selection}${selectsField('email')}:not(${selectsField(
          'displayName',
        )})`,
    ).join(', '),
    message:
      'A `User` selection carrying `email` names a person, so it selects `displayName` too: a member or collaborator cell reads `{ id email displayName }` off the same normalized record, and `returnPartialData: false` blanks the whole read when one writer leaves a field out. A selection of `id` alone, or of a counter off `me`, names no one and needs neither.',
  },
  {
    id: 'aliasedKeyField',
    selector: "Field[alias.value='id'][name.value!='id']",
    message:
      'Never alias another field as `id`. Apollo normalizes a record by the field named `id` in the answer, so an alias writes that value as the key and merges unrelated records; `@graphql-eslint/require-selections` also counts the alias as the key it requires.',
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
      '`as const` makes this `__typename` its own type, so no generated type checks it. Type the fixture by its document instead — `AnswerOf<typeof XDocument>`, `MockDataFor<typeof XDocument>`, `QueryDataFor<typeof XDocument>` or the generated fragment — which checks every `__typename` literal inside it AND fails when the selection gains a field the fixture omits. An answer completed from the SDL states `__typename` only to choose a union or interface member.',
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
      "A promise a timer resolves waits out real time. Await the thing itself: what the person sees with `findBy*`, the write's promise, `loadMore`, `whenIdle()`, or an operation through `EdgeServer` or `operationLog()` (__tests__/helpers/operationLog); a held answer sets the order of answers. A delay the code sets runs on the fake clock, stepped by the code's own constant: `await act(() => jest.advanceTimersByTimeAsync(DEBOUNCE_MS))`. docs/development.md § Testing.",
  },
  {
    id: 'componentTreeRead',
    selector:
      'MemberExpression[property.name=/^UNSAFE_/], MemberExpression[property.name=/^(findAll|find(All)?By(Type|Props))$/]:not([object.property.name=/^UNSAFE_/]), ObjectPattern > Property[key.name=/^UNSAFE_/]',
    message:
      "`UNSAFE_*` and the renderer's `findAll` / `findByType` / `findByProps` read the component tree, which ties a test to how a component is built: RNTL 13 calls them against recommended testing practices, and RNTL 14 removes them. Query what the person perceives (`getByRole`, then the text-input queries, then `getByText`; a `*testIDs` id last), drive it with `userEvent`, and assert with the specific matcher (`toBeVisible`, `toBeDisabled`, `toHaveStyle`; `toHaveProp` last). A glyph alone carrying a meaning is an accessibility gap in the component. docs/development.md § Testing.",
  },
  {
    // Navigating through the ref stays allowed: the guide does it.
    id: 'navigatorStateRead',
    selector:
      'CallExpression > MemberExpression.callee[property.name=/^(getCurrentRoute|getCurrentOptions|getRootState)$/]',
    message:
      "A test that reads the navigator's state (`getCurrentRoute`, `getCurrentOptions`, `getRootState`) checks the action, not the result. React Navigation's testing guide says \"Test the result, not the action… check if the expected components are rendered\", and keeps the container ref for code with no navigation object. Assert the screen that shows with `toBeVisible`; a native stack's bar title is drawn by the platform, so tell screens apart by what they show. docs/development.md § Testing.",
  },
  {
    id: 'bareInMemoryCache',
    selector:
      'Program:has(ImportDeclaration[source.value=/apolloMockProvider$/]) NewExpression[callee.name="InMemoryCache"]',
    message:
      'Use makeCache() from __tests__/helpers/apolloMockProvider (or let renderWithApollo build it). A bare InMemoryCache has no type policies and no possibleTypes, so the suite exercises a cache the app never runs.',
  },
  BARE_MOCKED_RESPONSE,
];

const entries = (list, allow, add) => [
  'error',
  ...list
    .filter(entry => !allow.includes(entry.id))
    .map(({ id, ...rest }) => rest),
  ...add,
];

/**
 * The production set, less the ids in `allow`, plus each scoped list in
 * `lists` (a file under two scopes takes both: the last config object that
 * sets the rule is the only one that counts) and extra `{ selector, message }`
 * entries in `add`.
 */
const restrictedSyntax = ({ allow = [], add = [], lists = [] } = {}) =>
  entries([...PRODUCTION_SYNTAX, ...lists.flat()], allow, add);

/** The production set plus the bans that hold in feature hooks only. */
const restrictedSyntaxForFeatureHooks = ({ lists = [], ...rest } = {}) =>
  restrictedSyntax({ ...rest, lists: [FEATURE_HOOK_SYNTAX, ...lists] });

/** The production set plus the bans that hold in UI whose actions own their haptic. */
const restrictedSyntaxForActionCallers = ({ lists = [], ...rest } = {}) =>
  restrictedSyntax({ ...rest, lists: [ACTION_CALLER_SYNTAX, ...lists] });

/** The production set plus the bans that hold in a cache field policy. */
const restrictedSyntaxForFieldPolicies = ({ lists = [], ...rest } = {}) =>
  restrictedSyntax({ ...rest, lists: [FIELD_POLICY_SYNTAX, ...lists] });

/** The test-only set; production entries do not apply to test files. */
const restrictedSyntaxForTests = ({ allow = [], add = [] } = {}) =>
  entries(TEST_SYNTAX, allow, add);

/** The document set; the production entries do not apply to `.graphql`. */
const restrictedSyntaxForDocuments = ({ allow = [], add = [] } = {}) =>
  entries(GRAPHQL_SYNTAX, allow, add);

module.exports = {
  restrictedSyntax,
  restrictedSyntaxForTests,
  restrictedSyntaxForFeatureHooks,
  restrictedSyntaxForActionCallers,
  restrictedSyntaxForFieldPolicies,
  restrictedSyntaxForDocuments,
  PRODUCTION_SYNTAX,
  FEATURE_HOOK_SYNTAX,
  ACTION_CALLER_SYNTAX,
  FIELD_POLICY_SYNTAX,
  SESSION_PATH_SYNTAX,
  ENTRY_POINT_SYNTAX,
  GUTTER_AUTHOR_SYNTAX,
  ROW_PRIMITIVE_SYNTAX,
  ROW_CARD_SYNTAX,
  FEATURE_SCREEN_SYNTAX,
  EXEMPT_SCREEN_SYNTAX,
  APP_ROOT_SYNTAX,
  TOAST_HOST_SYNTAX,
  REFRESH_CONTROL_SYNTAX,
  QUANTITY_INPUT_SYNTAX,
  GRAPHQL_SYNTAX,
  TEST_SYNTAX,
};
