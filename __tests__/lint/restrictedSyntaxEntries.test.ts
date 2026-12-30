// Kept rule test (lint config): docs/rules/README.md § Kept rule tests.
/**
 * The `no-restricted-syntax` entries, linted through the config that ships.
 * A selector is a string until something runs it: this pins each entry to the
 * code it is meant to catch, and the id coverage check keeps a new entry from
 * arriving untested.
 */
import { Linter } from 'eslint';
import * as typescriptParser from '@typescript-eslint/parser';
import { runInNode } from '#/test-utils/runInNode';

type Entry = { id: string; selector: string; message: string };
type Options = { allow?: string[]; lists?: Entry[][] };

const {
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
  restrictedSyntax,
  restrictedSyntaxForFeatureHooks,
  restrictedSyntaxForActionCallers,
  restrictedSyntaxForFieldPolicies,
  restrictedSyntaxForTests,
  restrictedSyntaxForDocuments,
} = require('../../eslint/restrictedSyntax.js') as {
  PRODUCTION_SYNTAX: Entry[];
  FEATURE_HOOK_SYNTAX: Entry[];
  ACTION_CALLER_SYNTAX: Entry[];
  FIELD_POLICY_SYNTAX: Entry[];
  SESSION_PATH_SYNTAX: Entry[];
  ENTRY_POINT_SYNTAX: Entry[];
  GUTTER_AUTHOR_SYNTAX: Entry[];
  ROW_PRIMITIVE_SYNTAX: Entry[];
  ROW_CARD_SYNTAX: Entry[];
  FEATURE_SCREEN_SYNTAX: Entry[];
  EXEMPT_SCREEN_SYNTAX: Entry[];
  APP_ROOT_SYNTAX: Entry[];
  TOAST_HOST_SYNTAX: Entry[];
  REFRESH_CONTROL_SYNTAX: Entry[];
  QUANTITY_INPUT_SYNTAX: Entry[];
  GRAPHQL_SYNTAX: Entry[];
  TEST_SYNTAX: Entry[];
  restrictedSyntax: (o?: Options) => unknown[];
  restrictedSyntaxForFeatureHooks: () => unknown[];
  restrictedSyntaxForActionCallers: () => unknown[];
  restrictedSyntaxForFieldPolicies: () => unknown[];
  restrictedSyntaxForTests: () => unknown[];
  restrictedSyntaxForDocuments: () => unknown[];
};
const linter = new Linter();

const lint = (code: string, entries: unknown[]) =>
  linter.verify(
    code,
    [
      {
        files: ['**/*.tsx'],
        languageOptions: {
          parser: typescriptParser,
          parserOptions: { ecmaFeatures: { jsx: true } },
        },
        rules: { 'no-restricted-syntax': entries as never },
      },
    ],
    'case.tsx',
  );

type Fixture = { id: string; invalid: string[]; valid: string[] };

const PRODUCTION_FIXTURES: Fixture[] = [
  {
    id: 'parseFloat',
    invalid: ['parseFloat("1");', 'Number.parseFloat("1");'],
    valid: ['parseDecimalInput("4,99");', 'Number.parseInt("4", 10);'],
  },
  {
    id: 'inlineImportType',
    invalid: ['type T = import("./other").Thing;'],
    valid: ['import type { Thing } from "./other"; type T = Thing;'],
  },
  {
    id: 'imperativeSheet',
    invalid: ['sheetRef.present();', 'modalRef.current.dismiss();'],
    valid: ['Keyboard.dismiss();', 'sheetRef.present(options);'],
  },
  {
    id: 'maxFontSizeMultiplier',
    invalid: ['const a = <Text maxFontSizeMultiplier={1.2} />;'],
    valid: ['const a = <Text role="body" />;'],
  },
  {
    id: 'allowFontScaling',
    invalid: ['const b = <Text allowFontScaling={false} />;'],
    valid: ['const b = <Text allowFontScaling />;'],
  },
  {
    id: 'handRolledSearch',
    invalid: ['items.filter(i => i.name.toLowerCase().includes(term));'],
    valid: [
      'filterByTerm(items, term, i => i.name);',
      'items.filter(i => i.done);',
    ],
  },
  {
    id: 'borderWidthLiteral',
    invalid: [
      'const s = { borderWidth: 1 };',
      'const s = { borderTopWidth: 0.5 };',
    ],
    valid: ['const s = { borderWidth: theme.borderWidth.hairline };'],
  },
  {
    id: 'hitSlopProp',
    invalid: [
      'const a = <Pressable hitSlop={8} />;',
      'const a = <Pressable hitSlop={{ top: 8, bottom: 8 }} />;',
      'const a = <Pressable hitSlop={hitSlop.md} />;',
    ],
    valid: ['const a = <Pressable style={styles.target} />;'],
  },
  {
    id: 'toastLiteral',
    invalid: ['toastService.show("Hello world");'],
    valid: ['toastService.show(t("pantry.saved"));', 'toastService.show("✕");'],
  },
  {
    id: 'toastServerMessage',
    invalid: ['alertService.alert(error.message);'],
    valid: ['alertService.alert(failure.body);'],
  },
  {
    id: 'toastTemplateLiteral',
    invalid: ['toastService.show(`Hi ${name}`);'],
    valid: ['toastService.show(t("greeting", { name }));'],
  },
  {
    id: 'scheduleOnRNInlineCallback',
    invalid: ['scheduleOnRN(() => {});', 'scheduleOnRN(function named() {});'],
    valid: ['scheduleOnRN(handleDismiss);', 'scheduleOnRN(handleSelect, id);'],
  },
  {
    id: 'scheduleOnRNTooManyArguments',
    invalid: ['scheduleOnRN(fn, 1, 2);'],
    valid: ['scheduleOnRN(fn, 1);'],
  },
  {
    id: 'rnTouchableInSwipeable',
    invalid: [
      'const a = <SwipeableItem><AppPressable onPress={f} accessibilityLabel={l} /></SwipeableItem>;',
    ],
    valid: [
      'const a = <SwipeableItem><Pressable onPress={f} accessibilityLabel={l} /></SwipeableItem>;',
    ],
  },
  {
    id: 'legacyShadowProp',
    invalid: [
      'const s = { shadowColor: "black" };',
      'const s = { shadowRadius: 3 };',
    ],
    valid: ['const s = { ...theme.shadows.md };'],
  },
  {
    id: 'sharedValueAssignment',
    invalid: ['progress.value = 1;'],
    valid: ['progress.set(1);', 'const v = progress.value;'],
  },
  {
    id: 'asConst',
    invalid: ['const steps = [1, 2] as const;'],
    valid: ['const steps = { a: 1 } satisfies Record<string, number>;'],
  },
  {
    id: 'unusedUseUnistyles',
    invalid: ['useUnistyles();'],
    valid: ['const { rt } = useUnistyles();'],
  },
  {
    id: 'combinedUnistyles',
    invalid: [
      'const a = <View style={{ ...styles.a, ...callerStyle }} />;',
      'const a = <View style={{ ...variantStyles2.a, opacity: 1 }} />;',
      'const a = <View style={{ ...styles.a(width) }} />;',
    ],
    valid: [
      'const a = <View style={[styles.a, styles.b, { opacity: 1 }]} />;',
      'const a = { ...base, style: styles.a };',
    ],
  },
  {
    id: 'modalPropsOverride',
    invalid: [
      'const a = <BottomSheetModal {...modalProps} onChange={f} />;',
      'const a = <BottomSheetModal {...modalProps} animatedIndex={g} />;',
    ],
    valid: [
      'const a = <BottomSheetModal {...modalProps} snapPoints={points} />;',
    ],
  },
  {
    id: 'optimisticResponseCast',
    invalid: [
      'useMutation(doc, { optimisticResponse: { item: { __typename: "X", id } as T } });',
    ],
    valid: ['useMutation(doc, { optimisticResponse: build(cache) });'],
  },
  {
    id: 'missingPressableLabel',
    invalid: [
      'const a = <Pressable onPress={f}><Icon /></Pressable>;',
      'const b = <PressableScale onPress={f}><Icon /></PressableScale>;',
    ],
    valid: [
      'const A = () => <Pressable onPress={f} accessibilityLabel={t("close")}><Icon /></Pressable>;',
      'const b = <Pressable onPress={f}><Text>{label}</Text></Pressable>;',
    ],
  },
  {
    id: 'callerFallbackAfterResolver',
    invalid: [
      "const m = () => localizedErrorMessage(err) || t('errors.generic');",
      "const m = () => localizedErrorMessage(err) ?? t('errors.generic');",
    ],
    valid: [
      "const m = () => localizedErrorMessage(err, t('errors.generic'));",
      "const m = () => other(err) || t('errors.generic');",
    ],
  },
  {
    id: 'asUnknown',
    invalid: ['const a = value as unknown as T;'],
    valid: ['const f = value as Profile;'],
  },
  {
    id: 'asNever',
    invalid: ['extractNodes(home.pantriesConnection as never);'],
    valid: ['extractNodes(home.pantriesConnection);'],
  },
  {
    id: 'asRecord',
    invalid: ['const a = value as Record<string, unknown>;'],
    valid: ['const b: Record<string, number> = {};'],
  },
  {
    id: 'asKeyof',
    invalid: [
      'const n = counts[`rating${n}Count` as keyof typeof counts];',
      'setValue(field as keyof FormValues, value);',
      'const keys = Object.keys(defaults) as (keyof FormData)[];',
      'const keys = Object.keys(defaults) as readonly (keyof FormData)[];',
      'const keys = Object.keys(defaults) as Array<keyof FormData>;',
      'const k = key as Extract<keyof FormData, string>;',
    ],
    valid: [
      'type K = keyof typeof table;',
      'const d = value as T[keyof T];',
      'if (isOwnKey(table, key)) use(table[key]);',
    ],
  },
  {
    id: 'asTranslationKey',
    invalid: ['const key = `errors.field.${field}` as TranslationKey;'],
    valid: ['const key: TranslationKey = "errors.field.name";'],
  },
  {
    id: 'refetchNetworkStatus',
    invalid: ['const refreshing = networkStatus === NetworkStatus.refetch;'],
    valid: ['const fetching = networkStatus === NetworkStatus.loading;'],
  },
  {
    id: 'sqlString',
    invalid: [
      'store.read("SELECT * FROM line WHERE id = ?", [id]);',
      'store.read(`SELECT id FROM ${TABLE.name} WHERE listId = ?`, [listId]);',
      'run(" DELETE FROM line");',
    ],
    valid: [
      'rowDb(store).select().from(lineRows).all();',
      'const status = "SELECTED";',
      'if (typed !== "DELETE") confirm();',
      'const note = `Selected ${count}`;',
    ],
  },
  {
    id: 'inactiveBehaviorOutsideHome',
    invalid: [
      "createBottomTabNavigator({ screenOptions: { lazy: true } satisfies O, screens: { Pantry: createBottomTabScreen({ screen: S, options: { inactiveBehavior: 'pause' } }) } });",
      "createNativeStackNavigator({ screens: { Profile: createNativeStackScreen({ screen: S, options: { inactiveBehavior: 'none' } }) } });",
      "export const detailOptions = { inactiveBehavior: 'none' };",
      "export const quoted = { 'inactiveBehavior': 'none' };",
      "createBottomTabNavigator({ screenOptions: { inactiveBehavior: 'none' } });",
      "createNativeStackNavigator({ screens: { Home: createNativeStackScreen({ screen: S, options: { inactiveBehavior: 'none' } }) } });",
    ],
    valid: [
      "createBottomTabNavigator({ screenOptions: { lazy: true, inactiveBehavior: 'none' } satisfies O, screens: { Pantry: createBottomTabScreen({ screen: S }) } });",
      "createNativeStackNavigator({ screens: { Home: createNativeStackScreen({ screen: S, options: { inactiveBehavior: 'none' } } satisfies K) } });",
    ],
  },
  {
    id: 'recipeDetailLink',
    invalid: [
      "export const s = { RecipeDetail: createNativeStackScreen({ screen: R, linking: 'recipe' }) };",
      "export const s = { RecipeDetail: createNativeStackScreen({ screen: R, linking: { path: 'r/:recipeId' } }) };",
    ],
    valid: [
      'export const s = { RecipeDetail: createNativeStackScreen({ screen: R, linking: null }) };',
      'export const s = { RecipeDetail: createNativeStackScreen({ screen: R }) };',
      "export const s = { RecipeLink: createNativeStackScreen({ screen: L, linking: 'recipes/:recipeId' }) };",
    ],
  },
  {
    id: 'edgeToEdgeLayoutUse',
    invalid: [
      "import { edgeToEdgeScreenLayout } from '#navigation/layouts/TopInsetLayout';",
      "import { edgeToEdgeScreenLayout as hero } from '../layouts/TopInsetLayout';",
      "import * as L from '#navigation/layouts/TopInsetLayout'; export const x = L.edgeToEdgeScreenLayout;",
    ],
    valid: [
      "// edgeToEdgeScreenLayout\nimport { topInsetScreenLayout } from '#navigation/layouts/TopInsetLayout';",
    ],
  },
  {
    id: 'navigatorLayoutUse',
    invalid: [
      "import { navigatorScreenLayout } from '#navigation/layouts/TopInsetLayout';",
    ],
    valid: ['/** `navigatorScreenLayout` */ export const a = 1;'],
  },
  {
    id: 'alertCarriesNews',
    invalid: [
      "alertService.alert(t('success.saved'));",
      "alertService.alert(t('errors.title'), tGlobal('profile.updatedBody'));",
      "alertService.alert(ok ? t('labels.done') : t('errors.saveFailed'));",
      "alertService.alert(t('errors.title'), t('home.invite.sentBody', { name }));",
      "alertService.alert(\n  // a comment, with a comma\n  t('errors.title'),\n  t('home.sentTitle'),\n);",
    ],
    valid: [
      "alertService.alert(t('errors.saveFailed'), t('errors.tryAgain'));",
      "alertService.alert(t('errors.x'), t('errors.y'), [{ text: t('labels.done') }]);",
      "toastService.success(t('success.saved'));",
      "alertService.alert(t('labels.doneEditing'));",
    ],
  },
  {
    id: 'moduleLevelProse',
    invalid: [
      "export const STEPS = [{ instruction:\n // c\n 'Swipe right to see item actions' }];",
      "const TABS = { all: { 'label': `All items` } };",
      "const make = () => ({ title: 'Fridge/Freezer' });",
      "export const COLUMNS = [{ header: 'Expiry date', render: () => null }];",
    ],
    valid: [
      "export const STEPS = [{ instruction: 'tutorial.swipeRight' }];",
      "function make() { const x = { title: 'Hello world' }; return x; }",
      "let TABS = [{ label: 'All items' }];",
      "export const OP = { operation: 'Add Item', title: 'lowercase words', label: 'Single' };",
      "const { title = 'Hello world' } = props;",
      "const T = { [title]: 'Hello world' };",
    ],
  },
  {
    id: 'moduleLevelTranslate',
    invalid: [
      "import { t } from '#i18n';\nexport const TITLE = t('labels.all');",
      "import { t } from '#i18n';\nexport const TABS = [{ label: t('labels.all') }];",
      "import { t as tGlobal } from '#i18n';\nconst TABS = { all: { title: tGlobal('labels.all') } };",
    ],
    valid: [
      "import { t } from '#i18n';\nexport const makeTabs = () => [{ label: t('labels.all') }];",
      "export const TABS = [{ label: 'labels.all' }];",
      "import { t } from '#i18n';\nexport const TABS = [{ label: () => t('labels.all') }];",
    ],
  },
  {
    id: 'getI18nCall',
    invalid: [
      "const i18n = getI18n();\nexport const label = i18n.t('labels.save');",
      "getI18n()?.t('labels.save');",
      "const { getI18n } = require('../i18n/config');\ngetI18n().t('labels.save');",
      "import { getI18n } from '../../i18n/config';\nexport const L = () => getI18n().t('labels.save');",
    ],
    valid: [
      "import { t } from '#i18n';\nt('labels.save');",
      "i18n.t('labels.save');",
    ],
  },
  {
    id: 'typedAmountNumber',
    invalid: [
      'export const F = () => { const [rate, setRate] = useState(\'\');\nconst save = () => onSave(Number(rate.trim()));\nreturn <TextInput value={rate} onChangeText={setRate} keyboardType="decimal-pad" />; };',
      "export const F = () => { const [n, setN] = useState('');\nconst save = () => onSave(Number(n));\nreturn <TextInput value={n} keyboardType={'numeric'} />; };",
      "export const save = (budgetInput: string) => Number(budgetInput.replace(' ', '').trim());",
      'export const save = (unitPriceInput: string) => Number(unitPriceInput);',
      'export const save = (costInput?: string) => Number(costInput?.trim());',
      'export const save = (QuantityInput: string) => Number(QuantityInput);',
    ],
    valid: [
      'export const save = (rate: string) => Number(rate);',
      'export const F = () => { const save = () => onSave(parseDecimalInput(rate));\nreturn <TextInput value={rate} keyboardType="decimal-pad" />; };',
      'export const n = (priceInput: string) => parseDecimalInput(priceInput);',
    ],
  },
  {
    id: 'quantityKeypad',
    invalid: [
      'export const F = () => <TextInput keyboardType="numbers-and-punctuation" />;',
      "export const F = () => <TextInput keyboardType={'numbers-and-punctuation'} />;",
      "export const props = { keyboardType: 'numbers-and-punctuation' };",
    ],
    valid: [
      'export const F = () => <QuantityTextInput value={amount} />;',
      'export const F = () => <TextInput keyboardType="decimal-pad" />;',
    ],
  },
  {
    id: 'rawPersist',
    invalid: [
      "const { persist } = require('zustand/middleware');",
      "const middleware = await import('zustand/middleware');",
      "useSeenItemsStore.persist.setOptions({ name: 'elsewhere' });",
    ],
    valid: [
      "const { immer } = require('zustand/middleware/immer');",
      'useSeenItemsStore.persist.setOptions({ skipHydration: true });',
      "navigation.setOptions({ name: 'x' });",
    ],
  },
  {
    id: 'oneShotNetworkOnly',
    invalid: [
      "client.query({ query: Q, fetchPolicy: 'network-only' });",
      "const opts = { fetchPolicy: 'network-only' };\nclient.query({ query: Q, ...opts });",
      'client.query<Q>({ query: Q, fetchPolicy: "network-only" });',
    ],
    valid: [
      'client.query({ query: Q });',
      "client.query({ query: Q, fetchPolicy: 'cache-first' });",
      "const r = useQuery(Q, { fetchPolicy: 'network-only' });",
      "client.query({ query: Q, nextFetchPolicy: 'network-only' });",
    ],
  },
  {
    id: 'setFailureHandler',
    invalid: [
      'queueManager.setFailureHandler(handleQueueFailure);',
      'queueManager?.setFailureHandler(() => {});',
      'const { setFailureHandler } = queueManager; setFailureHandler(h);',
    ],
    valid: [
      'registerQueueFailureHandler();',
      'queueManager.setDrainedHandler(onDrained);',
    ],
  },
  {
    id: 'controllerInputWithoutRef',
    invalid: [
      'const a = <Controller control={control} name="name" render={({ field }) => <FormInput value={field.value} />} />;',
      'const b = <Controller control={control} name="unit" render={({ field }) => <UnitAutocompleteField variant="inline" value={field.value} />} />;',
      'const c = <Controller control={control} name="size" render={({ field: size }) => <Controller control={control} name="unit" render={({ field }) => <View><AmountInput ref={field.ref} value={field.value} /><ThemedTextInput value={size.value} /></View>} />} />;',
      'const d = <Controller control={control} name="name" render={function render({ field }) { return <BaseInput {...field} />; }} />;',
      'const e = <Controller control={control} name="tags" render={({ field }) => <TagInput value={field.value} />} />;',
    ],
    valid: [
      'const a = <Controller control={control} name="name" render={({ field }) => <FormInput ref={field.ref} value={field.value} />} />;',
      'const b = <Controller control={control} name="unit" render={({ field }) => <UnitAutocompleteField chaining={{ inputRef: field.ref }} value={field.value} />} />;',
      'const c = <Controller control={control} name="unit" render={({ field }) => <UnitAutocompleteField variant="modal" value={field.value} />} />;',
      'const d = <FormInput value={value} onChangeText={setValue} />;',
      'const e = <Controller control={control} name="x" render={({ field }) => <Input {...inputProps} value={field.value} />} />;',
    ],
  },
  {
    id: 'formMessageTiming',
    invalid: [
      "const form = useForm({ resolver, mode: 'onChange' });",
      "const form = useForm<Values>({ defaultValues, reValidateMode: 'onBlur' });",
      "setValue('unitId', id, { shouldDirty: true, shouldValidate: true });",
    ],
    valid: [
      'const form = useForm<Values>({ resolver, defaultValues: { mode } });',
      "setValue('unitId', id, { shouldValidate: isSubmitted });",
      "openForm({ mode: 'edit' });",
    ],
  },
  {
    id: 'devGatedMetric',
    invalid: [
      "if (__DEV__) { Telemetry.histogram('render_ms', ms); }",
      "if (__DEV__ && verbose) Telemetry.increment('cache_writes');",
      "__DEV__ && Telemetry.histogram('render_ms', ms);",
      "if (!__DEV__) flush(); else Telemetry.gauge('dev_only_depth', depth);",
      "const n = __DEV__ ? Telemetry.increment('dev_only') : undefined;",
      "if (__DEV__ && verbose && deep) { Telemetry.gauge('dev_depth', depth); }",
    ],
    valid: [
      "Telemetry.histogram('render_ms', ms);",
      "if (!__DEV__) Telemetry.increment('release_only');",
      "if (__DEV__) logger.debug('render', ms);",
      "if (__DEV__) { Telemetry.trackEvent('dev_event'); }",
      "if (sampled) Telemetry.histogram('render_ms', ms);",
      "const n = __DEV__ ? undefined : Telemetry.increment('release_only');",
    ],
  },

  {
    id: 'markHomeAsDefaultSender',
    invalid: [
      'const [m] = useMutation(MarkHomeAsDefaultDocument);',
      "const w = useLocalWrite(markHomeAsDefaultWrite, { fallback: '' });",
      'void sendLocalWrite(cache, markHomeAsDefaultWrite, variables, mutate, settle);',
      'export const markDefaultAgainWrite = defineRowWrite(MarkHomeAsDefaultDocument, { rows });',
    ],
    valid: [
      'export const markHomeAsDefaultWrite = defineRowWrite(MarkHomeAsDefaultDocument, { rows });',
      "const createHome = useLocalWrite(createHomeWrite, { fallback: '' });",
      'const { markAsDefault } = useMarkHomeAsDefault();',
    ],
  },
  {
    id: 'refetchByName',
    invalid: [
      "client.refetchQueries({ include: ['Missing'] });",
      "client.refetchQueries({ 'include': ['Missing'] });",
      'client.refetchQueries({ include: [`Missing`] });',
      "client.refetchQueries({ include: on ? ['Missing'] : [] });",
      "useMutation(Doc, { refetchQueries: ['Missing'] });",
      "client.mutate({ mutation: Doc, refetchQueries: ['Missing'] });",
      "useMutation(Doc, { refetchQueries: () => ['Missing'] });",
      'client.refetchQueries({ include });',
      'client.refetchQueries({ include: names });',
      'client.refetchQueries(options);',
      'useMutation(Doc, { refetchQueries });',
      'client.refetchQueries({ include: [name] });',
    ],
    valid: [
      "client.refetchQueries({ include: 'active' });",
      'client.refetchQueries({ include: [GetHomesDocument, { query: Doc }] });',
      "refetchByName(client, ['ListSavings']);",
    ],
  },
  {
    id: 'rawConnectivity',
    invalid: [
      'const online = useIsOnline();',
      'const online = state.isOnline;',
      'const { isOnline } = network;',
    ],
    valid: [
      'const offline = useIsApiUnavailable();',
      'const isOnline = true;',
      'const status = { isOnline: true };',
      'type Network = { isOnline: boolean };',
    ],
  },
  {
    id: 'fetchMore',
    invalid: [
      'await query.fetchMore({ variables });',
      "const label = 'fetchMore failed';",
    ],
    valid: [
      'await fetchPage(query, { variables });',
      '// a fetchMore runs on the watcher\nconst a = 1;',
    ],
  },
  {
    id: 'transientQueryResync',
    invalid: [
      'useQuery(SearchItemsDocument, { variables });',
      'useLazyQuery(PantryAnalyticsDocument);',
      'useQuery(SearchItemsDocument, options);',
      'useQuery(CanConvertDocument, ready ? { variables } : skipToken);',
      'useQuery(CanConvertDocument, ready ? options : skipToken);',
      'useQuery(CanConvertDocument, a ? (b ? { variables } : skipToken) : { refetchOn: false });',
    ],
    valid: [
      'useQuery(SearchItemsDocument, { variables, refetchOn: false });',
      'useQuery(CanConvertDocument, ready ? { variables, refetchOn: false } : skipToken);',
      'useQuery(GetPantryDocument, { variables });',
    ],
  },
  {
    id: 'useMutationOnError',
    invalid: [
      'useMutation(UpdateItemDocument, { onError: report });',
      'useMutation(UpdateItemDocument, { onError(error) { report(error); } });',
    ],
    valid: [
      'useMutation(UpdateItemDocument, { localFirst: true });',
      'useSubscription(FeedPokesDocument, { onError: report });',
    ],
  },
  {
    id: 'unwrapPayload',
    invalid: ['const item = unwrapPayload(result);'],
    valid: ['const item = appliedPayload(result.data);'],
  },
  {
    id: 'localizedUnitField',
    invalid: [
      "const isMl = unit.localizedSymbol === 'mL';",
      'const { localizedName } = unit;',
      'const [localizedName] = names;',
    ],
    valid: [
      "const isMl = unit.symbol === 'mL';",
      "const unit = { localizedName: 'Litre' };",
      'type Unit = { localizedName: string };',
    ],
  },
  {
    id: 'bareMockedResponse',
    invalid: [
      'const mock: MockedResponse = { request: { query: GetPantryDocument } };',
    ],
    valid: [
      'const mock: MockedResponse<GetPantryQuery> = { request: { query: GetPantryDocument } };',
    ],
  },
  {
    id: 'largeFontSizeWithoutLeading',
    invalid: [
      "const styles = StyleSheet.create(theme => ({ title: { fontSize: theme.typography.fontSize['2xl'], fontWeight: '700' } }));",
      'const s = { fontSize: 28 };',
      "const s = { fontSize: theme.typography.fontSize['3xl'] + 2 };",
    ],
    valid: [
      'const s = { fontSize: 28, lineHeight: 34 };',
      "const s = { fontSize: theme.typography.fontSize['2xl'], lineHeight };",
      'const s = { fontSize: theme.typography.fontSize.xl };',
      'const s = { fontSize: 22 };',
    ],
  },
  {
    id: 'listUnderControlsTakesLeadIn',
    invalid: [
      'const A = () => { const inset = useScreenListInset(); return <ListWithControls />; };',
      'const A = () => { const inset = useScreenListInset({ belowControls: false }); return <ListWithControls />; };',
    ],
    valid: [
      'const A = () => { const inset = useScreenListInset({ belowControls: true }); return <ListWithControls />; };',
      'const A = () => { const inset = useScreenListInset(); return <View />; };',
    ],
  },
  {
    id: 'outcomeHapticBesideToast',
    invalid: [
      "async function save() {\n  HapticService.error();\n  await reportFailure();\n  toastService.error(t('errors.saveFailed'));\n}",
      "const f = async () => { await HapticService.success(); void toastService.success(t('x')); };",
    ],
    valid: [
      "function a() { HapticService.selection(); toastService.error(t('x')); }",
      "function a() { HapticService.error(); if (x) { toastService.error(t('x')); } }",
      "function a() { HapticService.error(); toastService.info(t('x')); }",
    ],
  },
  {
    id: 'pageGutterRead',
    invalid: [
      'const a = theme.layout.pageGutter;',
      'const { pageGutter } = theme.layout;',
    ],
    valid: [
      '// theme.layout.pageGutter',
      'const a = theme.layout.rowGap;',
      "const a = theme.layout['pageGutter'];",
    ],
  },
  {
    id: 'listSheetSkipsGutter',
    invalid: [
      'const A = () => <Sheet visible={open} mode="list" onDismiss={() => close()} />;',
    ],
    valid: [
      'const A = () => <Sheet mode="form" />;',
      "const A = () => <Sheet mode={'list'} />;",
    ],
  },
  {
    id: 'chipScrollRowHostFlush',
    invalid: ['const A = () => <ChipScrollRow chips={c} />;'],
    valid: [
      'const A = () => <View style={styles.gutter}><ChipScrollRow /></View>;',
      'const A = () => <Screen gutter="page"><ChipScrollRow /></Screen>;',
    ],
  },
  {
    id: 'skeletonListFlush',
    invalid: [
      'const A = () => <>{Array.from({ length: 4 }, (_, i) => <RowSkeleton key={i} />)}</>;',
    ],
    valid: [
      'const A = () => <>{Array.from({ length: 4 }, (_, i) => <Row key={i} />)}</>;',
      'const A = () => <RowSkeleton />;',
    ],
  },
  {
    id: 'sheetHidesCard',
    invalid: [
      'const A = () => <Sheet mode="action" />;\nconst styles = StyleSheet.create(theme => ({\n  card: {\n    backgroundColor: theme.colors.surface,\n    padding: theme.spacing.md,\n  },\n}));',
    ],
    valid: [
      'const A = () => <Sheet />;\nconst styles = StyleSheet.create(theme => ({ field: { backgroundColor: theme.colors.surface, borderWidth: theme.borderWidth.hairline } }));',
      'const A = () => <View />;\nconst styles = StyleSheet.create(theme => ({ card: { backgroundColor: theme.colors.surface } }));',
    ],
  },
  {
    id: 'sheetNestsScrollable',
    invalid: [
      'const A = () => <Sheet visible onDismiss={close}><FlatList style={[styles.list, open && styles.open]} data={rows} /></Sheet>;',
      'const Rows = () => <FlashList data={rows} />;\nconst A = () => <Sheet mode="form"><Rows /></Sheet>;',
    ],
    valid: [
      'const A = () => <Sheet mode="form"><ScrollView horizontal /></Sheet>;',
      'const A = () => <View><FlatList data={rows} /></View>;',
    ],
  },

  {
    id: 'handRolledSafeArea',
    invalid: [
      "import { SafeAreaView as Inset } from 'react-native-safe-area-context';",
      'const a = <RN.SafeAreaView />;',
    ],
    valid: [
      "import { useSafeAreaInsets } from 'react-native-safe-area-context';",
      '// a View + padding, not SafeAreaView',
    ],
  },
  {
    id: 'plainBackOnScreen',
    invalid: [
      'const a = <Screen header={{ back: goBack }} />;',
      'const a = <Screen header={{ title, back: () => navigation.goBack() }} />;',
    ],
    valid: [
      'const a = <Screen header={{ back: signOut }} />;',
      'const a = <SubScreen header={{ back: goBack }} />;',
    ],
  },
  {
    id: 'gutterOffWithoutList',
    invalid: [
      'const a = <Screen gutter="none" />;',
      'const a = <SubScreen gutter="none" scroll="view" />;',
    ],
    valid: [
      'const a = <Screen gutter="none" scroll="list" />;',
      'const a = <Screen gutter="page" />;',
    ],
  },
  {
    id: 'toastProviderWraps',
    invalid: [
      'const App = () => (<ToastProvider position="top"><RootNavigator /></ToastProvider>);',
    ],
    valid: ['const App = () => <><GlobalBackdrop /><ToastProvider /></>;'],
  },
  {
    id: 'flashListHalfWired',
    invalid: [
      'const L = () => { const { perfCallbacks } = useFlashListPerformance(o); return <FlashList CellRendererComponent={perfCallbacks.CellRendererComponent} onLoad={x} />; };',
    ],
    valid: [
      'const L = () => { const { perfCallbacks } = useFlashListPerformance(o); return <FlashList CellRendererComponent={perfCallbacks.CellRendererComponent} onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect} />; };',
      'const L = () => <FlashList />;',
    ],
  },
];

const TEST_FIXTURES: Fixture[] = [
  {
    id: 'rawCacheSeed',
    invalid: [
      'cache.writeQuery({ query: Q, data });',
      'client.cache.writeFragment({ id, fragment: F, data });',
    ],
    valid: [
      'seedQuery(cache, { query: Q, data });',
      'seedFragment(cache, { id, fragment: F, data });',
    ],
  },
  {
    id: 'fixedSleep',
    invalid: [
      'await new Promise(resolve => setTimeout(resolve, 50));',
      'const wait = () => new Promise(r => { setTimeout(r, 10); });',
      'new Promise(resolve => { timer = setTimeout(() => resolve(1), 500); });',
    ],
    valid: [
      'await act(() => jest.advanceTimersByTimeAsync(DEBOUNCE_MS));',
      'setTimeout(() => socket.open(), 1);',
      'new Promise(resolve => { finish = resolve; });',
    ],
  },
  {
    id: 'componentTreeRead',
    invalid: [
      'screen.UNSAFE_root.findAll(node => node.props.name === "close");',
      'screen.UNSAFE_getByType(AddMealSheet).props.onClose();',
      'expect(screen.UNSAFE_queryByProps({ visible: true })).toBeNull();',
      'const { UNSAFE_getByType } = render(<Pantry />);',
      'screen.root.findAll(node => node.type === "View");',
      'screen.root.findByType(Icon);',
      'const rows = root.findAllByProps({ testID: "row" });',
    ],
    valid: [
      'expect(screen.getByRole("button", { name: "Save" })).toBeVisible();',
      'expect(screen.getByTestId(pantryTestIDs.list)).toHaveStyle({ flex: 1 });',
      'expect(await screen.findByText("Milk")).toBeVisible();',
      'const rows = await screen.findAllByRole("button");',
      'const meals = plan.days.find(day => day.date === today);',
      'const [first] = rows.filter(row => row.done);',
    ],
  },
  {
    id: 'navigatorStateRead',
    invalid: [
      'expect(navigationRef.getCurrentRoute()?.name).toBe("Pantry");',
      'expect(navigationRef.getCurrentOptions()).toMatchObject({ title: "Pantry" });',
      'const state = ref.current?.getRootState();',
    ],
    valid: [
      'navigationRef.navigate("Pantry");',
      'expect(screen.getByText("Pantry screen")).toBeVisible();',
      'const { selectedPantryId } = useStore.getState();',
    ],
  },
  {
    id: 'apolloReactMock',
    invalid: ['jest.mock("@apollo/client/react");'],
    valid: ['jest.mock("#services/haptic");'],
  },
  {
    id: 'typenameAsConst',
    invalid: ["const a = { __typename: 'Home' as const, id: 'h1' };"],
    valid: [
      "const a: HomeNode = { __typename: 'Home', id: 'h1' };",
      'const steps = [1, 2] as const;',
    ],
  },
  {
    id: 'bareInMemoryCache',
    invalid: [
      'import { renderWithApollo } from "#/test-utils/apolloMockProvider"; const cache = new InMemoryCache();',
    ],
    valid: [
      'import { makeCache } from "#/test-utils/apolloMockProvider"; const cache = makeCache();',
      'const cache = new InMemoryCache();',
    ],
  },
  {
    id: 'bareMockedResponse',
    invalid: [
      'const mock: MockedResponse = { request: { query: GetPantryDocument }, result: { data: {} } };',
      'const mock: MockedResponse = {\n  result: { data: { rows: [] } },\n  request: { query: GetPantryDocument },\n};',
    ],
    valid: [
      'const mock: MockFor<typeof GetPantryDocument> = { request: { query: GetPantryDocument } };',
      'const mock: MockedResponse = recordMock(GetPantryDocument, {}).mock;',
      'const mocks: MockedResponse[] = [];',
    ],
  },
];

const FEATURE_HOOK_FIXTURES: Fixture[] = [
  {
    id: 'renderTimeReadFragment',
    invalid: [
      'export function useA() { const x = client.cache.readFragment(o); }',
      'export const useA = () => { const x = cache.readFragment(o); };',
      'export function useA() { return edges.map(e => cache.readFragment(e)); }',
      'export function useA() { const r = (() => xs.filter(x => cache.readFragment(x)))(); }',
      'export function useA() { const x = id ? client.cache.readFragment(o) : null; }',
    ],
    valid: [
      'export function useA() { const onSave = () => cache.readFragment(o); return { onSave }; }',
      'export function useA() { useEffect(() => { cache.readFragment(o); }, []); }',
      'export function useA() { useMutation(D, { update: c => c.readFragment(o) }); }',
      'export function useA() { function snapshot() { return cache.readFragment(o); } }',
      'export function useA() { return () => xs.map(x => cache.readFragment(x)); }',
      'function readRow(cache) { return cache.readFragment(o); }',
      'export function useA() { const x = useFragment({ fragment, from }); }',
    ],
  },
];

const ACTION_CALLER_FIXTURES: Fixture[] = [
  {
    id: 'actionHapticAtCaller',
    invalid: [
      'const onToggle = () => { HapticService.selection(); void toggle(id); };',
      'const onDelete = () => { HapticService.warning(); void remove(id); };',
    ],
    valid: [
      'const onToggle = () => { void toggle(id); };',
      'const onPressIn = () => { HapticService.light(); };',
    ],
  },
];

const FIELD_POLICY_FIXTURES: Fixture[] = [
  {
    id: 'fieldPolicyReadsRowId',
    invalid: [
      "const seen = edges.filter(e => readField('id', e.node) === id);",
      "const id = readField<string>('id', edge.node);",
      "const id = options.readField('id', edge.node);",
    ],
    valid: [
      "const version = readField('version', ref);",
      'const id = readEdgeNodeId(edge);',
    ],
  },
];

const SESSION_PATH_FIXTURES: Fixture[] = [
  {
    id: 'bareSessionError',
    invalid: [
      "throw new Error('No refresh token');",
      "observer.error(new Error('refresh failed'));",
      "const e = new Error('x'); throw e;",
    ],
    valid: [
      "throw new SessionError(ErrorCode.AuthRefreshTokenInvalid, 'No refresh token');",
      "throw new RefreshRejectedError(code, 'Refresh token expired');",
      'const client = requireApolloClient();',
      'if (error instanceof Error) throw error;',
    ],
  },
];

// index.js's first five imports, in order; the stores import names its call.
const [CLOCK, PROFILER, POLYFILL, INSTALL, STORES] = [
  './src/services/performance/startupClock',
  './src/services/performance/armStartupProfiling',
  'react-native-get-random-values',
  './src/app/installNativePlatform',
  './src/store/persistedStores',
];
const ENTRY_ORDER = [CLOCK, PROFILER, POLYFILL, INSTALL, STORES];
const imports = (sources: string[]) =>
  sources
    .map(source =>
      source === STORES
        ? `import { startPersistedStores } from '${source}';`
        : `import '${source}';`,
    )
    .join('\n') + '\n';

const ENTRY_POINT_FIXTURES: Fixture[] = [
  {
    id: 'entryImportOrder',
    invalid: [
      imports([
        CLOCK,
        PROFILER,
        POLYFILL,
        INSTALL,
        './src/i18n/config',
        STORES,
      ]) + 'startPersistedStores();\n',
      imports([CLOCK, PROFILER, POLYFILL, INSTALL]) +
        'startPersistedStores();\n',
    ],
    valid: [
      imports(ENTRY_ORDER) +
        "startPersistedStores();\nimport App from './App';\n",
      "/*\nimport './src/legacy/boot';\n*/\n" +
        imports(ENTRY_ORDER) +
        'startPersistedStores();\n',
    ],
  },
  {
    id: 'entryFirstStatement',
    invalid: [
      imports(ENTRY_ORDER) + 'configureLogger();\nstartPersistedStores();\n',
      imports(ENTRY_ORDER) + 'void startPersistedStores();\n',
    ],
    valid: [
      imports(ENTRY_ORDER) +
        "startPersistedStores();\nconfigureLogger();\nimport App from './App';\n",
    ],
  },
];

// A gutter author reads the token, so each case does.
const GUTTER =
  'const s = { x: { paddingHorizontal: theme.layout.pageGutter } };\n';

const GUTTER_AUTHOR_FIXTURES: Fixture[] = [
  {
    id: 'gutterAuthorStoppedReading',
    invalid: ['const a = 1;'],
    valid: ['const a = theme.layout.pageGutter;'],
  },
  {
    id: 'gutterAuthorZeroesGutter',
    invalid: [
      GUTTER + 'const t = { empty: { paddingHorizontal: 0 } };',
      GUTTER + 'const t = { marginHorizontal: 0.5 };',
    ],
    valid: [
      GUTTER + 'const t = { paddingVertical: 0 };',
      GUTTER + 'const t = { paddingHorizontal: 8 };',
    ],
  },
];

const ROW_PRIMITIVE_FIXTURES: Fixture[] = [
  {
    id: 'rowPrimitiveDrawsCard',
    invalid: [
      'const s = StyleSheet.create(theme => ({ rowSurface: { variants: { pressed: { opacity: 0.5 } }, marginBottom: theme.spacing.sm } }));',
      'const s = { rowContent: { ...theme.shadows.card } };',
      'const s = { rowContent: { borderTopLeftRadius: 4 } };',
      'const s = { rowSurface: { boxShadow: x } };',
    ],
    valid: [
      'const s = { rowContent: { gap: 4, paddingHorizontal: 2 } };',
      'const s = { rowTextGap: { marginTop: 4 } };',
    ],
  },
  {
    id: 'rowWrapperOrClip',
    invalid: ['const s = { rowWrapper: {} };', "const s = { 'rowClip': {} };"],
    valid: ['const s = { rowSurface: {} };'],
  },
];

// RowCard's own card, which every case starts from.
const ROW_CARD =
  "const styles = StyleSheet.create(theme => ({ card: { marginBottom: theme.layout.rowGap, borderRadius: theme.radii.xl, ...theme.shadows.card }, clip: { overflow: 'hidden' } }));\n";

const ROW_CARD_FIXTURES: Fixture[] = [
  {
    id: 'rowShellInsetsItself',
    invalid: [
      ROW_CARD.replace('marginBottom', 'paddingHorizontal: 2, marginBottom'),
      ROW_CARD.replace('marginBottom', 'marginLeft: 2, marginBottom'),
    ],
    valid: [ROW_CARD],
  },
  {
    id: 'rowCardDrawsNoCard',
    invalid: [
      ROW_CARD.replace('theme.radii.xl', 'theme.radii.lg'),
      ROW_CARD.replace("'hidden'", "'visible'"),
      ROW_CARD.replace('...theme.shadows.card', 'opacity: 1'),
    ],
    valid: [ROW_CARD],
  },
];

const FEATURE_SCREEN_FIXTURES: Fixture[] = [
  {
    id: 'screenRendersNoScaffold',
    invalid: [
      'export const A = () => <View><Header /></View>;',
      'export const A = () => <Foo.Screen />;',
    ],
    valid: [
      'export const A = () => <SubScreen title="x" />;',
      'export const A = () => <FormScreen />;',
    ],
  },
];

const EXEMPT_SCREEN_FIXTURES: Fixture[] = [
  {
    id: 'exemptScreenRendersScaffold',
    invalid: ['export const A = () => <Screen />;'],
    valid: ['export const A = () => <PantryItemForm />;'],
  },
];

const APP_ROOT_FIXTURES: Fixture[] = [
  {
    id: 'toastBeforeBackdrop',
    invalid: [
      'const App = () => <View><GlobalBackdrop /><ToastProvider /></View>;\nconst Nav = () => <ToastProvider />;',
      'const App = () => <View><GlobalBackdrop /></View>;',
      'const App = () => <View><GlobalBackdrop /><ToastProvider /><ToastProvider /></View>;',
    ],
    valid: [
      'const App = () => <View><Content /><GlobalBackdrop />{/* last */}<ToastProvider /></View>;',
    ],
  },
];

const TOAST_HOST_FIXTURES: Fixture[] = [
  {
    id: 'toastHostContext',
    invalid: [
      'const C = React.createContext(null);',
      'const C = createContext(null);',
    ],
    valid: ['const C = createValueContext();', 'const C = useContext(X);'],
  },
];

// themedComponents.tsx's two controls, each on its own base.
const REFRESH_IMPORTS =
  "import { RefreshControl as RNRefreshControl } from 'react-native';\nimport { RefreshControl } from 'react-native-gesture-handler';\n";
const REFRESH_CONTROLS =
  'export const ThemedRefreshControl = withUnistyles(RefreshControl, t);\nexport const PlainScrollRefreshControl = withUnistyles(RNRefreshControl, t);';

const REFRESH_CONTROL_FIXTURES: Fixture[] = [
  {
    id: 'themedRefreshControlBase',
    invalid: [
      REFRESH_IMPORTS +
        REFRESH_CONTROLS.replace(
          '(RefreshControl, t)',
          '(RNRefreshControl, t)',
        ),
      "import { RefreshControl as RNRefreshControl } from 'react-native';\nimport { RefreshControl as GestureRefresh } from 'react-native-gesture-handler';\nimport { RefreshControl } from '#components/atoms/other';\n" +
        REFRESH_CONTROLS,
    ],
    valid: [REFRESH_IMPORTS + REFRESH_CONTROLS],
  },
  {
    id: 'plainRefreshControlBase',
    invalid: [
      REFRESH_IMPORTS +
        'export const ThemedRefreshControl = withUnistyles(RefreshControl, t);',
      "import { RefreshControl as RNRefreshControl } from 'react-native-gesture-handler';\nimport { RefreshControl } from 'react-native-gesture-handler';\n" +
        REFRESH_CONTROLS,
    ],
    valid: [REFRESH_IMPORTS + REFRESH_CONTROLS],
  },
];

const QUANTITY_INPUT_FIXTURES: Fixture[] = [
  {
    id: 'largeFontSizeWithoutLeadingButQuantityInput',
    invalid: ['const s = { quantityHint: { fontSize: 30 } };'],
    valid: [
      "const s = { quantityInput: { fontSize: theme.typography.fontSize['5xl'] } };",
    ],
  },
];

const GRAPHQL_FIXTURES: Fixture[] = [
  {
    id: 'mutationRootFieldCount',
    invalid: [
      'mutation A { __typename deletePantry(input: {id: "1"}) { __typename ... on ValidationError { issues { path } } } }',
      'mutation B { deletePantry(input: {id: "1"}) { __typename ... on ValidationError { issues { path } } } deleteHome(input: {id: "1"}) { __typename ... on ValidationError { issues { path } } } }',
      'mutation C { ...M }',
    ],
    valid: [
      'mutation A { deletePantry(input: {id: "1"}) { __typename ... on ValidationError { issues { path } } } }',
      'query Q { me { id email displayName } pantries { __typename } }',
    ],
  },
  {
    id: 'mutationWithoutErrorArm',
    invalid: [
      'mutation A { bulk(input: {}) { __typename ... on P { converged } } }',
    ],
    valid: [
      'mutation A { deletePantry(input: {id: "1"}) { __typename ... on DeletePantryPayload { converged } ... on Error { code disposition message } ... on ValidationError { issues { path } } } }',
      'mutation B { deletePantry(input: {id: "1"}) { __typename ... on DeletePantryPayload { converged } ... on ValidationError { code disposition message issues { path } } } }',
      'mutation C { bulk(input: {}) { __typename } }',
    ],
  },
  {
    id: 'refusalWithoutDisposition',
    invalid: [
      'mutation A { deletePantry(input: {id: "1"}) { ... on DeletePantryPayload { converged } ... on Error { code message } ... on ValidationError { issues { path } } } }',
      'mutation B { bulk(input: {}) { ... on P { results { success failure { code message } } } ... on Error { code disposition message } } }',
      'fragment F on DeletePantryResult { ... on Error { code message } }',
    ],
    valid: [
      'mutation A { deletePantry(input: {id: "1"}) { ... on DeletePantryPayload { converged } ... on Error { code disposition message } ... on ValidationError { issues { path } } } }',
      'mutation B { bulk(input: {}) { ... on P { results { success failure { code disposition message } } } ... on Error { code disposition message } } }',
      'query R { recipeCapture(id: "1") { id failure } }',
    ],
  },
  {
    id: 'mutationWithoutValidationErrorArm',
    invalid: [
      'mutation A { deletePantry(input: {id: "1"}) { __typename } }',
      'mutation B { deletePantry(input: {id: "1"}) { ... on DeletePantryPayload { converged } ... on Error { code disposition message } } }',
      'mutation C { removed: deletePantry(input: {id: "1"}) { ... on Error { code disposition message } } }',
    ],
    valid: [
      'mutation A { deletePantry(input: {id: "1"}) { ... on DeletePantryPayload { converged } ... on Error { code disposition message } ... on ValidationError { issues { path } } } }',
      'mutation B { bulk(input: {}) { ... on P { converged } ... on Error { code disposition message } } }',
    ],
  },
  {
    id: 'validationErrorArmWithoutIssues',
    invalid: [
      'mutation A { deletePantry(input: {id: "1"}) { ... on Error { code disposition message } ... on ValidationError { code } } }',
      'mutation B { deletePantry(input: {id: "1"}) { ... on Error { code disposition message } ... on ValidationError { issues { message } } } }',
      'mutation C { deletePantry(input: {id: "1"}) { ... on Error { code disposition message } ... on ValidationError { issues { field { path } } } } }',
    ],
    valid: [
      'mutation A { deletePantry(input: {id: "1"}) { ... on Error { code disposition message } ... on ValidationError { issues { path } } } }',
    ],
  },
  {
    id: 'priceReadinessOutsidePrompt',
    invalid: [
      'query ShoppingList { shoppingList(id: "1") { id priceReadiness { enough } } }',
      'fragment useList_list on ShoppingList { id priceReadiness { enough } }',
      'subscription PricePromptReadiness { shoppingListChanged { id priceReadiness { enough } } }',
    ],
    valid: [
      'query PricePromptReadiness($id: ID!) { shoppingList(id: $id) { id priceReadiness { enough } } }',
    ],
  },
  {
    id: 'partialPurchaseInfo',
    invalid: [
      'fragment A on ShoppingListItem { id purchaseInfo { isPurchased unitPrice } }',
      'fragment C on ShoppingListItem { id purchaseInfo { isPurchased purchasedQuantity unitPrice purchasedAt movedToPantryAt } }',
      'fragment D on ShoppingListItem { id purchaseInfo { movedToPantryAt } }',
      'fragment E on ShoppingListItem { id purchaseInfo { ...SomeOtherFragment } }',
      'fragment G on ShoppingListItem { id purchaseInfo { ... on ShoppingListItemPurchaseInfo { isPurchased unitPrice } } }',
      'fragment H on ShoppingListItem { id purchaseInfo { isPurchased movedToPantryAt unitPrice } }',
    ],
    valid: [
      'fragment A on ShoppingListItem { id purchaseInfo { ...ShoppingListItemPurchaseInfoFragment } }',
      'fragment B on ShoppingListItem { id purchaseInfo { isPurchased } }',
      'fragment C on ShoppingListItem { id purchaseInfo { isPurchased movedToPantryAt } }',
      'fragment D on ShoppingListItem { id purchaseInfo { isPurchased movedToPantryAt purchasedQuantity unitPrice purchasedAt purchasedBy { id } store { id name } } }',
    ],
  },
  {
    id: 'personWithoutDisplayName',
    invalid: [
      'query Q { me { id email } }',
      'fragment F on User { id email }',
      'query Q { home(id: "1") { members { user { id email } } } }',
      'fragment F on ShoppingListCollaborator { id collaborator { id email } }',
      'mutation M { acceptShoppingListInvite(input: {}) { ... on AcceptShoppingListInvitePayload { shoppingListCollaborator { collaborator { id email } } } ... on Error { code disposition message } ... on ValidationError { issues { path } } } }',
    ],
    valid: [
      'query Q { me { id email displayName } }',
      'query Q { me { id unreadCount } }',
      'fragment F on HomeInvite { id email }',
      'mutation M { acceptShoppingListInvite(input: {}) { ... on AcceptShoppingListInvitePayload { shoppingListCollaborator { id email } } ... on Error { code disposition message } ... on ValidationError { issues { path } } } }',
      'mutation M { inviteToShoppingList(input: {}) { shoppingListCollaborator { id email } ... on ValidationError { issues { path } } } }',
    ],
  },
  {
    id: 'aliasedKeyField',
    invalid: ['query Q { me { id: email displayName } }'],
    valid: [
      'query Q { me { id email displayName } }',
      'query Q { me { userId: id } }',
    ],
  },
];

/**
 * The documents' entries match the graphql-eslint parser's AST. Its ESM-only
 * dependencies are out of Jest's reach, so the documents lint in a plain Node
 * process, with the config the module exports.
 */
const lintDocuments = (codes: string[]) => {
  const reported = runInNode<string[][]>(`
    const { Linter } = require('eslint');
    const { parser } = require('@graphql-eslint/eslint-plugin');
    const { restrictedSyntaxForDocuments } = require('./eslint/restrictedSyntax.js');
    const config = [{
      files: ['**/*.graphql'],
      languageOptions: { parser },
      rules: { 'no-restricted-syntax': restrictedSyntaxForDocuments() },
    }];
    const linter = new Linter();
    report(${JSON.stringify(codes)}.map(code =>
      linter.verify(code, config, 'case.graphql').map(m => m.message),
    ));
  `);
  const byCode = new Map(codes.map((code, i) => [code, reported[i] ?? []]));
  return (code: string) =>
    (byCode.get(code) ?? []).map(message => ({ message }));
};

type Suite = {
  label: string;
  list: Entry[];
  fixtures: Fixture[];
  entries: unknown[];
  verify?: (code: string, entries: unknown[]) => Array<{ message: string }>;
};

// Each suite lints with what the config gives the files its list is scoped to.
const suites: Suite[] = [
  {
    label: 'production',
    list: PRODUCTION_SYNTAX,
    fixtures: PRODUCTION_FIXTURES,
    entries: restrictedSyntax(),
  },
  {
    label: 'feature-hook',
    list: FEATURE_HOOK_SYNTAX,
    fixtures: FEATURE_HOOK_FIXTURES,
    entries: restrictedSyntaxForFeatureHooks(),
  },
  {
    label: 'action-caller',
    list: ACTION_CALLER_SYNTAX,
    fixtures: ACTION_CALLER_FIXTURES,
    entries: restrictedSyntaxForActionCallers(),
  },
  {
    label: 'field-policy',
    list: FIELD_POLICY_SYNTAX,
    fixtures: FIELD_POLICY_FIXTURES,
    entries: restrictedSyntaxForFieldPolicies(),
  },
  {
    label: 'test-only',
    list: TEST_SYNTAX,
    fixtures: TEST_FIXTURES,
    entries: restrictedSyntaxForTests(),
  },
  {
    label: 'session-path',
    list: SESSION_PATH_SYNTAX,
    fixtures: SESSION_PATH_FIXTURES,
    entries: restrictedSyntax({ lists: [SESSION_PATH_SYNTAX] }),
  },
  {
    label: 'entry-point',
    list: ENTRY_POINT_SYNTAX,
    fixtures: ENTRY_POINT_FIXTURES,
    entries: restrictedSyntax({ lists: [ENTRY_POINT_SYNTAX] }),
  },
  {
    label: 'gutter-author',
    list: GUTTER_AUTHOR_SYNTAX,
    fixtures: GUTTER_AUTHOR_FIXTURES,
    entries: restrictedSyntax({
      allow: ['pageGutterRead'],
      lists: [GUTTER_AUTHOR_SYNTAX],
    }),
  },
  {
    label: 'row-primitive',
    list: ROW_PRIMITIVE_SYNTAX,
    fixtures: ROW_PRIMITIVE_FIXTURES,
    entries: restrictedSyntax({ lists: [ROW_PRIMITIVE_SYNTAX] }),
  },
  {
    label: 'row-card',
    list: ROW_CARD_SYNTAX,
    fixtures: ROW_CARD_FIXTURES,
    entries: restrictedSyntax({ lists: [ROW_CARD_SYNTAX] }),
  },
  {
    label: 'feature-screen',
    list: FEATURE_SCREEN_SYNTAX,
    fixtures: FEATURE_SCREEN_FIXTURES,
    entries: restrictedSyntax({ lists: [FEATURE_SCREEN_SYNTAX] }),
  },
  {
    label: 'exempt-screen',
    list: EXEMPT_SCREEN_SYNTAX,
    fixtures: EXEMPT_SCREEN_FIXTURES,
    entries: restrictedSyntax({ lists: [EXEMPT_SCREEN_SYNTAX] }),
  },
  {
    label: 'app-root',
    list: APP_ROOT_SYNTAX,
    fixtures: APP_ROOT_FIXTURES,
    entries: restrictedSyntax({ lists: [APP_ROOT_SYNTAX] }),
  },
  {
    label: 'toast-host',
    list: TOAST_HOST_SYNTAX,
    fixtures: TOAST_HOST_FIXTURES,
    entries: restrictedSyntax({ lists: [TOAST_HOST_SYNTAX] }),
  },
  {
    label: 'refresh-control',
    list: REFRESH_CONTROL_SYNTAX,
    fixtures: REFRESH_CONTROL_FIXTURES,
    entries: restrictedSyntax({ lists: [REFRESH_CONTROL_SYNTAX] }),
  },
  {
    label: 'quantity-input',
    list: QUANTITY_INPUT_SYNTAX,
    fixtures: QUANTITY_INPUT_FIXTURES,
    entries: restrictedSyntax({
      allow: ['largeFontSizeWithoutLeading'],
      lists: [QUANTITY_INPUT_SYNTAX],
    }),
  },
  {
    label: 'document',
    list: GRAPHQL_SYNTAX,
    fixtures: GRAPHQL_FIXTURES,
    entries: restrictedSyntaxForDocuments(),
    verify: lintDocuments(
      GRAPHQL_FIXTURES.flatMap(f => [...f.invalid, ...f.valid]),
    ),
  },
];

describe.each(suites)('$label no-restricted-syntax entries', suite => {
  const messageOf = (id: string) =>
    suite.list.find(entry => entry.id === id)?.message;

  it('gives every entry a fixture', () => {
    const covered = new Set(suite.fixtures.map(f => f.id));
    expect(suite.list.map(e => e.id).filter(id => !covered.has(id))).toEqual(
      [],
    );
    expect(suite.fixtures.map(f => f.id).filter(id => !messageOf(id))).toEqual(
      [],
    );
  });

  it.each(suite.fixtures)('$id reports the code it names', fixture => {
    const message = messageOf(fixture.id);
    const verify = suite.verify ?? lint;

    for (const code of fixture.invalid) {
      const reported = verify(code, suite.entries).map(m => m.message);
      expect({ code, reported }).toEqual({ code, reported: [message] });
    }

    for (const code of fixture.valid) {
      expect({ code, reported: verify(code, suite.entries) }).toEqual({
        code,
        reported: [],
      });
    }
  });
});

describe('restrictedSyntax()', () => {
  it('drops only what an override names, and never leaks the config-only id', () => {
    const kept = restrictedSyntax({ allow: ['parseFloat'] });
    expect(lint('parseFloat("1");', kept)).toEqual([]);
    expect(lint('useUnistyles();', kept)).toHaveLength(1);
    expect(kept.slice(1).every(entry => !('id' in (entry as object)))).toBe(
      true,
    );
  });
});
