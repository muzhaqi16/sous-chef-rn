/**
 * `no-restricted-imports`, shared rather than duplicated: a config object that
 * sets the rule replaces its options, so an override retyping a shorter list
 * silently un-bans the rest. `restrictedImports({ allow })` makes an override
 * name what it drops; `__tests__/lint/restrictedImportsAreNotDropped.test.ts`
 * holds that. A module of the app's own that only named files may import is a
 * one-door policy in `boundaries.js`.
 */
const MEMOIZERS = ['useMemo', 'useCallback', 'memo'];
const MEMOIZATION_MESSAGE =
  'The React Compiler memoizes, so useMemo, useCallback and memo are not used. A profile that shows a re-render on unchanged props, or an effect that must not re-fire on a value, goes to the user: lifting this ban is a config change. A stable reference for a dependency array is a module-scope function. .claude/rules/react.md.';
// `@types/react` does not mark `forwardRef` deprecated, so `no-deprecated`
// cannot see it.
const FORWARD_REF_MESSAGE =
  'React 19 passes `ref` to a function component as a prop: take `ref` in the props and drop forwardRef (react.dev/reference/react/forwardRef; `npx codemod react/19/remove-forward-ref`).';

const RESTRICTED_IMPORT_PATHS = [
  {
    name: 'react-native',
    importNames: [
      'StyleSheet',
      'Text',
      'Pressable',
      'TouchableOpacity',
      'TouchableHighlight',
      'TouchableNativeFeedback',
      'TouchableWithoutFeedback',
      'ActivityIndicator',
      'FlatList',
      'SectionList',
    ],
    message:
      'Use the project re-exports/atoms for app-wide consistency: FlatList/SectionList → FlashList with an explicit renderScrollComponent (RN lists do not take part in the gesture arbitration swipeable rows need); StyleSheet → "react-native-unistyles"; Text → "#components/atoms/Text" (role/tone typography, where a role carries size, weight and leading together); Pressable → "#components/atoms/themedComponents" (or AppPressable/PressableScale for press feedback, or GesturePressable for gesture composition). ActivityIndicator → one of the themed spinners in "#components/atoms/themedComponents" (Themed, Muted, Error, Success, OnPrimary, OnError); a raw one renders in the platform\'s default colour rather than the theme\'s. Touchables are deprecated — use Pressable. For RN Text/Pressable *types*, import `type { TextProps, TextStyle, PressableProps }` (type-only imports are fine).',
  },
  {
    name: 'react-native-gesture-handler',
    importNames: ['Pressable'],
    message:
      'Use `GesturePressable` from "#components/atoms/GesturePressable": on Android the raw one drops TalkBack\'s double tap until a finger has pressed it.',
  },
  {
    name: 'react',
    importNames: MEMOIZERS,
    message: MEMOIZATION_MESSAGE,
  },
  {
    name: 'react',
    importNames: ['forwardRef'],
    message: FORWARD_REF_MESSAGE,
  },
  {
    name: 'yup',
    importNames: ['number'],
    message:
      "Import `number` from '#utils/validation/number'. yup reads a rule's default message when the rule is built, and its own names the field by its path, in English; that module sets the app's copy first, so a number rule written without a message still speaks the reader's language.",
  },
  {
    name: 'react-i18next',
    message:
      "Import from '#i18n' instead — it is the single entry point for translation, and it types each key by its namespace: your feature's copy, plus the shared copy. `const { t } = useTranslation('<feature>')` in components and hooks; `translateIn('<feature>')` at module scope, or `import { t }` for shared copy. Only src/i18n's own entry files may reach for react-i18next directly (exempted in this config).",
  },
  {
    name: 'react-native-permissions',
    message:
      "Use `PermissionService` from '#services/permissions/PermissionService'. It normalises the platform statuses to granted/denied/blocked/undetermined, treats LIMITED as granted and UNAVAILABLE as blocked, and owns `openSettings()` for the twice-denied case that a re-prompt cannot resolve.",
  },
  {
    name: 'fraction.js',
    message:
      'Use formatQuantityForDisplay / formatQuantityAsFraction from \'#utils/formatQuantity\'. A second fraction table decides its own denominators and precision, so the same 1/3 cup reads as "0.33" on one screen and "0.33333334" on the next.',
  },
  {
    name: 'date-fns',
    importNames: [
      'format',
      'formatDistance',
      'formatDistanceToNow',
      'formatDistanceStrict',
      'formatRelative',
      'formatDuration',
      'lightFormat',
    ],
    message:
      "Use the shared formatters in '#utils/formatters/date' or '#utils/dateUtils'. A direct format() call takes no locale, so the date stays English after a language change.",
  },
  {
    name: 'react-native-turbo-image',
    message:
      "Use `CachedImage` from '#components/atoms/CachedImage' — one wrapper owns the caching policy, the recycling key and the placeholder. A second call site pins a second set of options.",
  },
  {
    name: '@react-native-vector-icons/ionicons',
    message:
      "Use `Icon` from '#components/atoms/Icon' with a `tone`, so the glyph colour follows the theme. For an icon NAME type, import `type { IconName }` from the same module. A colour the tone set cannot express is a missing entry in TONE_TO_COLOR, not a reason to import the glyph package.",
  },
  {
    name: '@react-navigation/native',
    importNames: ['useNavigation'],
    message:
      "Use `useAppNavigation` from '#hooks/navigation/useAppNavigation'. It is the one place that knows screen names, so a rename surfaces as a type error rather than a runtime miss, and its `goBack` guards on `canGoBack`. For an escape hatch it returns the raw prop: `const { navigation } = useAppNavigation()` gives you `dispatch` and `addListener`.",
  },
  {
    name: 'react-native-reanimated',
    importNames: ['useReducedMotion'],
    message:
      "Don't branch an animation on reduce motion — `withTiming`, `withSpring`, `withRepeat` and the entering/exiting builders already collapse under the OS setting with no config, so a component that checks it is a second mechanism for a concern the library owns. `useMotionEnabled` from '#hooks/animations/useMotionEnabled' is the ONE read, and only for what a zero duration cannot stop: a loop's resting state, an ambient illustration.",
  },
  {
    name: 'react-native-unistyles/reanimated',
    importNames: ['useAnimatedTheme'],
    message:
      "Use `useAnimatedTheme` from '#hooks/ui/useAnimatedTheme'. Unistyles' own drops its listener while a paused screen is hidden and re-subscribes without re-reading the theme, so a screen revealed after a theme change keeps animating in the old one. (src/hooks/ui/__tests__/useAnimatedTheme.test.tsx).",
  },
  {
    name: '#i18n/config',
    importNames: ['getI18n'],
    message:
      "Translate through `t` from '#i18n' (aliased `tGlobal` in a .tsx), or `useTranslation()` in a component. The module-scope `t` IS `getI18n().t` with the fallback and options overloads in front of it, so reaching the instance loses the fallback form and bypasses the entry point that pins the namespace. Reaching it for something other than translating — changing the language, reading the current one — belongs in src/i18n, which is exempt.",
  },
  {
    name: 'zustand/middleware',
    importNames: ['persist'],
    message:
      "Persist a store with `persistStore` from '#store/persistedStores'. Its `name` must be a key a session end deletes (`SESSION_SCOPED_PERSISTED` in '#store/sessionScopedStores') or one kept on purpose (`KeptPersistedKey`), so a persisted store cannot leave the previous person's data on a shared device.",
  },
];

const RESTRICTED_IMPORT_PATTERNS = [
  // gitignore syntax: `\\#` is a literal `#`, and only the helpers' own
  // folder is re-included.
  {
    group: ['\\#/*', '!\\#/test-utils'],
    message:
      "Reach src through its folder's alias (`#utils/…`, not `#/utils/…`): tsconfig.json gives each top-level src folder one, and a ban written for that spelling does not see a second. Only the test helpers are `#/test-utils/…`.",
  },
  {
    group: ['**/*Fragments.generated'],
    importNames: [
      // Dead scalar/leaf fragments — fields are inlined where used.
      'UnitBasicFragment',
      'UnitBasicFragmentDoc',
      'UnitFullFragment',
      'UnitFullFragmentDoc',
      'StoreFieldsFragment',
      'StoreFieldsFragmentDoc',
      'BrandFieldsFragment',
      'BrandFieldsFragmentDoc',
      'UserProfileFieldsFragment',
      'UserProfileFieldsFragmentDoc',
      'UserProfileFullFragment',
      'UserProfileFullFragmentDoc',
      'UserSummaryFragment',
      'UserSummaryFragmentDoc',
      // "God" fragments, decomposed into colocated component fragments.
      'PantryItemFragment',
      'PantryItemFragmentDoc',
      'PantryItemDisplay',
      'PantryItemDisplayFragment',
      'PantryItemDisplayFragmentDoc',
      'ShoppingListItemFragment',
      'ShoppingListItemFragmentDoc',
      'MealPlanFullFragment',
      'MealPlanFullFragmentDoc',
      'RecipeFragment',
      'RecipeFragmentDoc',
      'ItemFragment',
      'ItemFragmentDoc',
      'ItemDisplayFragment',
      'ItemDisplayFragmentDoc',
      'ItemCoreFragment',
      'ItemCoreFragmentDoc',
      'HomeFragment',
      'HomeFragmentDoc',
    ],
    message:
      'This fragment was deleted or decomposed. Use a colocated `<Consumer>_<entity>` fragment instead (sibling .graphql file next to the consumer). See .claude/rules/data-layer.md § Fragments and documents.',
  },
];

/** `allow`: { '<module>': true | ['<importName>'] }. `add`: extra path entries. */
const restrictedImports = ({ allow = {}, add = [] } = {}) => [
  'error',
  {
    paths: [
      ...RESTRICTED_IMPORT_PATHS.flatMap(entry => {
        const allowed = allow[entry.name];
        if (allowed === true) return [];
        if (!allowed || !entry.importNames) return [entry];
        const importNames = entry.importNames.filter(
          name => !allowed.includes(name),
        );
        return importNames.length ? [{ ...entry, importNames }] : [];
      }),
      ...add,
    ],
    patterns: RESTRICTED_IMPORT_PATTERNS,
  },
];

// `no-restricted-imports` sees a named import only, so `React.useMemo` on the
// default import passes it; `no-restricted-properties` holds that form.
// `forwardRef` is matched on any object, as a jest mock factory reaches React
// as `require('react')` under its own name.
const restrictedProperties = () => [
  'error',
  ...MEMOIZERS.map(property => ({
    object: 'React',
    property,
    message: MEMOIZATION_MESSAGE,
  })),
  { property: 'forwardRef', message: FORWARD_REF_MESSAGE },
];

module.exports = { restrictedImports, restrictedProperties };
