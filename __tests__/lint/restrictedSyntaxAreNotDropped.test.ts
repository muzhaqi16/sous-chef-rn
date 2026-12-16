// Kept rule test (lint config): docs/rules/README.md § Kept rule tests.
/**
 * A config object that sets a rule REPLACES its options rather than merging
 * them, so an override that retypes a shorter `no-restricted-syntax` list
 * silently un-bans everything it left out. Overrides go through
 * `restrictedSyntax({ allow, lists })` so a drop is deliberate and named; this asserts
 * none appears by omission.
 */
import fs from 'fs';
import path from 'path';

type Entry = { selector: string; message: string };
type RuleConfig = ['error', ...Entry[]];
// A composed block's `files` nests one level: each pair is an intersection.
type Files = string | Array<string | string[]>;
type Override = {
  files: Files;
  rules?: Record<string, unknown>;
};

const project = require('../../eslint/project.js') as {
  base: { rules: Record<string, RuleConfig> };
  overrides: Override[];
};
const syntax = require('../../eslint/restrictedSyntax.js') as {
  PRODUCTION_SYNTAX: Array<{ id: string; selector: string }>;
  TEST_SYNTAX: Array<{ id: string; selector: string }>;
  GRAPHQL_SYNTAX: Array<{ id: string; selector: string }>;
};

const ROOT = path.join(__dirname, '../..');
const RULE = 'no-restricted-syntax';

const selectorsOf = (rule: RuleConfig) =>
  (rule.slice(1) as Entry[]).map(e => e.selector);
const patternsOf = (files: Files) => [files].flat(2);

const TEST_SELECTORS = syntax.TEST_SYNTAX.map(e => e.selector);
const DOCUMENT_SELECTORS = syntax.GRAPHQL_SYNTAX.map(e => e.selector);

const selectorFor = (id: string) =>
  [...syntax.PRODUCTION_SYNTAX, ...syntax.TEST_SYNTAX].find(e => e.id === id)
    ?.selector;

/**
 * An override may legitimately allow a ban — the module that IS the mechanism
 * the entry points at. Each entry states which file set allows which id, keyed
 * by one of the override's files; a composed block holding that file inherits it.
 */
const ALLOWED_DROPS: Record<string, string[]> = {
  'src/replica/**': ['sqlString'],
  'src/native/storage/rowDatabase.ts': ['sqlString'],
  'src/utils/parseDecimalInput.ts': ['parseFloat'],
  'src/components/atoms/QuantityTextInput.tsx': ['quantityKeypad'],
  'src/hooks/ui/useStandardBottomSheet.tsx': ['imperativeSheet'],
  '**/*.{js,mjs,cjs}': ['moduleLevelProse', 'fetchMore', 'handRolledSafeArea'],
  'e2e/**/*.ts': ['moduleLevelProse'],
  'src/features/pantry/screens/registration.ts': ['edgeToEdgeLayoutUse'],
  'src/navigation/RootNavigator.tsx': ['navigatorLayoutUse'],
  'src/navigation/layouts/TopInsetLayout.tsx': [
    'edgeToEdgeLayoutUse',
    'navigatorLayoutUse',
  ],
  'src/i18n/**/*.ts': ['getI18nCall'],
  'src/hooks/utils/fetchPage.ts': ['oneShotNetworkOnly'],
  'src/features/recipes/hooks/useRecipeIngredientMatching.ts': [
    'oneShotNetworkOnly',
  ],
  'src/apollo/offlineQueue/queueManager.ts': [
    'rawConnectivity',
    'oneShotNetworkOnly',
  ],
  'src/apollo/offlineQueue/queueFailureHandler.ts': [
    'rawConnectivity',
    'setFailureHandler',
  ],
  'src/features/home/hooks/useMarkHomeAsDefault.ts': [
    'markHomeAsDefaultSender',
  ],
  'src/apollo/utils/refetchByName.ts': ['refetchByName'],
  'src/store/**': ['rawConnectivity'],
  'src/apollo/links/refreshToken.ts': ['rawConnectivity'],
  'src/utils/formatQuantity.ts': ['localizedUnitField'],
  'src/features/catalog/hooks/useResolveUnit.ts': ['localizedUnitField'],
  'src/styles/commonStyles.ts': ['pageGutterRead'],
  'src/features/shoppingList/components/QuantityEditSheet/QuantityEditSheet.tsx':
    ['largeFontSizeWithoutLeading'],
  'src/features/pantry/ui/StockCheckSheet.tsx': ['chipScrollRowHostFlush'],
  'src/components/atoms/PaginationFooter.tsx': ['skeletonListFlush'],
  'src/components/templates/SubScreen.tsx': ['plainBackOnScreen'],
};

const base = project.base.rules[RULE];

const activeOverrides = project.overrides.filter(
  (o): o is Override & { rules: Record<string, RuleConfig> } =>
    Array.isArray(o.rules?.[RULE]),
);

// Test files swap the production list for the test-only one wholesale, and
// `.graphql` documents for theirs; every other override narrows or extends the
// production list.
const isTestSwap = (rule: RuleConfig) =>
  selectorsOf(rule).every(s => TEST_SELECTORS.includes(s));
const isDocumentSwap = (rule: RuleConfig) =>
  selectorsOf(rule).every(s => DOCUMENT_SELECTORS.includes(s));

const testSwaps = activeOverrides.filter(o => isTestSwap(o.rules[RULE]!));
const testSwapCovering = (pattern: string, only = false) =>
  testSwaps.find(o => {
    const files = patternsOf(o.files);
    return only
      ? files.length === 1 && files[0] === pattern
      : files.includes(pattern);
  });

describe('no-restricted-syntax overrides', () => {
  it('finds the rule and the overrides that redeclare it', () => {
    // A config that stopped declaring the rule would pass every check below.
    expect(selectorsOf(base!).length).toBeGreaterThan(10);
    expect(activeOverrides.length).toBeGreaterThan(1);
    expect(testSwaps).toHaveLength(4);
  });

  it('keeps every production entry in every override that narrows the list', () => {
    const baseSelectors = selectorsOf(base!);

    const dropped = activeOverrides
      .filter(
        o => !isTestSwap(o.rules[RULE]!) && !isDocumentSwap(o.rules[RULE]!),
      )
      .flatMap(override => {
        const files = patternsOf(override.files);
        const allowed = files
          .flatMap(file => ALLOWED_DROPS[file] ?? [])
          .map(selectorFor);
        const kept = new Set(selectorsOf(override.rules[RULE]!));

        return baseSelectors
          .filter(s => !kept.has(s) && !allowed.includes(s))
          .map(s => `${files[0]} drops ${s}`);
      });

    expect(dropped).toEqual([]);
  });

  it('keeps the whole test-only list on test files', () => {
    const swap = testSwapCovering('**/*.test.ts');
    expect(selectorsOf(swap!.rules[RULE]!)).toEqual(TEST_SELECTORS);
  });

  it('keeps the whole document list on .graphql files', () => {
    const swap = activeOverrides.find(o =>
      patternsOf(o.files).includes('**/*.graphql'),
    );
    expect(selectorsOf(swap!.rules[RULE]!)).toEqual(DOCUMENT_SELECTORS);
  });

  it('lets the seed exemptions drop only the raw-seed ban', () => {
    const exempt = testSwapCovering(
      '__tests__/apollo/normalizedRowMerge.library.test.ts',
    );
    expect(selectorsOf(exempt!.rules[RULE]!)).toEqual(
      TEST_SELECTORS.filter(s => s !== selectorFor('rawCacheSeed')),
    );
  });

  it('lets the mock builder drop only the raw-seed and bare-mock bans', () => {
    const builder = testSwapCovering(
      '__tests__/helpers/apolloMockProvider.tsx',
      true,
    );
    const dropped = ['rawCacheSeed', 'bareMockedResponse'].map(selectorFor);
    expect(selectorsOf(builder!.rules[RULE]!)).toEqual(
      TEST_SELECTORS.filter(s => !dropped.includes(s)),
    );
  });

  it('lets tests outside the data layer drop only the Apollo-helper bans', () => {
    const outside = testSwaps.find(o => 'ignores' in o);
    const helperBans = [
      'apolloReactMock',
      'rawCacheSeed',
      'bareInMemoryCache',
    ].map(selectorFor);
    expect(selectorsOf(outside!.rules[RULE]!)).toEqual(
      TEST_SELECTORS.filter(s => !helperBans.includes(s)),
    );
  });

  it('keeps the allowed-drop list honest', () => {
    const globs = activeOverrides.flatMap(o => patternsOf(o.files));
    expect(Object.keys(ALLOWED_DROPS).filter(f => !globs.includes(f))).toEqual(
      [],
    );
    expect(
      Object.values(ALLOWED_DROPS)
        .flat()
        .filter(id => !selectorFor(id)),
    ).toEqual([]);
  });

  it('names only files that exist', () => {
    // A renamed file leaves its scope behind, and the rule stops reaching it.
    const literal = activeOverrides
      .flatMap(o => patternsOf(o.files))
      .filter(pattern => !/[*?{}[\]!]/.test(pattern));
    expect(
      literal.filter(file => !fs.existsSync(path.join(ROOT, file))),
    ).toEqual([]);
  });
});
