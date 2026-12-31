// Kept rule test (lint config): docs/rules/README.md § Kept rule tests.
/**
 * The feature API boundary, exercised through the config that ships.
 *
 * A policy that matches nothing reports nothing, which reads exactly like a
 * clean tree — so these assert what the boundary BLOCKS, not only what it
 * allows. Each case lints synthetic text at a real file's path: the type-aware
 * parser needs the file to be in the tsconfig program, and a path that is not
 * fails to parse, which would make every case pass vacuously.
 */
import { runInNode } from '#/test-utils/runInNode';

type Case = {
  label: string;
  filePath: string;
  code: string;
  blocked: boolean;
};

const VALUE_USE = 'export const y: unknown = x;\n';

const RECIPES_HOOK = 'src/features/recipes/hooks/useDeferredSearch.ts';
const PANTRY_HOOK = 'src/features/pantry/hooks/usePantryIntake.ts';
const TODAY_SCREEN = 'src/features/today/screens/TodayMain.tsx';

const CASES: Case[] = [
  {
    label: "another feature's utils, imported for a value",
    filePath: RECIPES_HOOK,
    code: `import { x } from '#features/pantry/utils/pantryFilters';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "another feature's offline queue surface",
    filePath: RECIPES_HOOK,
    code: `import { x } from '#features/pantry/offline/replayPreparers';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "another feature's generated documents, imported for a value",
    filePath: RECIPES_HOOK,
    code: `import { x } from '#features/pantry/graphql/pantry.generated';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    // The allowance that replaced a per-feature `except` list.
    label: "another feature's generated fragment, imported as a TYPE",
    filePath: RECIPES_HOOK,
    code: "import type { X } from '#entities/pantryItem/stock.generated';\nexport type Y = X;\n",
    blocked: false,
  },
  {
    label: "another feature's internals, imported as a TYPE",
    filePath: RECIPES_HOOK,
    code: "import type { LocationFilter } from '#features/pantry/utils/pantryFilters';\nexport type Y = LocationFilter;\n",
    blocked: true,
  },
  {
    label: "another feature's *Fragments.generated.ts, imported as a TYPE",
    filePath: RECIPES_HOOK,
    code: "import type { ShoppingListItemPurchaseInfoFragment } from '#features/shoppingList/graphql/shoppingListFragments.generated';\nexport type Y = ShoppingListItemPurchaseInfoFragment;\n",
    blocked: false,
  },
  {
    label: "another feature's public hook",
    filePath: RECIPES_HOOK,
    code: `import { x } from '#features/pantry/hooks/pantryDataTypes';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    // The capture negation: same feature, same directory, allowed.
    label: "the same feature's own internals",
    filePath: 'src/features/pantry/screens/FilteredPantryItems.tsx',
    code: `import { x } from '#features/pantry/utils/pantryFilters';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: "shared code reaching into a feature's utils",
    filePath: 'src/hooks/ui/useTextEnlarged.ts',
    code: `import { x } from '#features/pantry/utils/pantryFilters';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    // The queue sits below the features: it takes these from `registry.data`.
    label: 'the offline queue importing a feature’s replay preparers',
    filePath: 'src/apollo/offlineQueue/preparationRegistry.ts',
    code: `import { x } from '#features/pantry/offline/replayPreparers';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a phone service importing what a feature holds offline',
    filePath: 'src/services/push/pushNotificationRouting.ts',
    code: `import { x } from '#features/notifications/offline/notificationData';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'an entity reaching into a feature',
    filePath: 'src/entities/shoppingList/localMove.ts',
    code: `import { x } from '#features/pantry/utils/pantryFilters';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a feature writing through an entity',
    filePath: 'src/features/receipts/hooks/useReceiptCheckIn.ts',
    code: `import { x } from '#entities/shoppingList/localMove';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    // Matching by capture covers a feature nobody added to a list.
    label: 'a feature no zone ever enumerated',
    filePath: 'src/features/onboarding/hooks/useCompleteOnboarding.ts',
    code: `import { x } from '#features/pantry/utils/pantryFilters';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    // A hook that needs the phone stays beside its screen, its writes with it.
    label: 'a hook beside its screen that writes',
    filePath: 'src/features/receipts/screens/useReceiptScan.ts',
    code: `import { x } from '#apollo/utils/settleMutation';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: "another feature's cache writers",
    filePath: RECIPES_HOOK,
    code: `import { x } from '#features/pantry/cache/typePolicies';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "shared code reaching into a feature's cache",
    filePath: 'src/i18n/localeTypes.ts',
    code: `import { x } from '#features/pantry/cache/typePolicies';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    // A type counts: the fragment ties the logic to the feature.
    label: "domain logic naming a feature's type",
    filePath: 'src/domain/items/createItemMapping.ts',
    code: "import type { X } from '#features/catalog/hooks/useItemForEdit.generated';\nexport type Y = X;\n",
    blocked: true,
  },

  {
    label: "a registry reaching into a feature's internals",
    filePath: 'src/features/registry.static.ts',
    code: `import { x } from '#features/pantry/utils/pantryFilters';\n${VALUE_USE}`,
    blocked: true,
  },

  {
    label: "the cache registry reading a feature's cache policies",
    filePath: 'src/features/registry.cache.ts',
    code: `import { x } from './pantry/cache/typePolicies';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: "another registry reading a feature's cache",
    filePath: 'src/features/registry.static.ts',
    code: `import { x } from './pantry/cache/typePolicies';\n${VALUE_USE}`,
    blocked: true,
  },

  // ── One door per internal ──
  {
    label: "React Native's TextInput outside the themed atom",
    filePath: 'src/components/molecules/SearchBar.tsx',
    code: `import { TextInput as x } from 'react-native';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "React Native's TextInput in the themed atom",
    filePath: 'src/components/atoms/themedComponents.tsx',
    code: `import { TextInput as x } from 'react-native';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: "gorhom's text input in a sheet",
    filePath: 'src/features/recipes/ui/CookMealSheet.tsx',
    code: `import { BottomSheetTextInput as x } from '@gorhom/bottom-sheet';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "gorhom's modal outside the wrapper",
    filePath: 'src/components/templates/Sheet.tsx',
    code: `import { BottomSheetModal as x } from '@gorhom/bottom-sheet';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a sheet rendering the wrapped modal itself',
    filePath: 'src/features/recipes/ui/CookMealSheet.tsx',
    code: `import { useStandardBottomSheet as x } from '#hooks/ui/useStandardBottomSheet';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'the shell rendering the wrapped modal',
    filePath: 'src/components/templates/Sheet.tsx',
    code: `import { useStandardBottomSheet as x } from '#hooks/ui/useStandardBottomSheet';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: "the wrapper's types, beside the shell",
    filePath: 'src/components/templates/SheetCloseGuard.tsx',
    code: "import type { SheetDiscardGuard } from '#hooks/ui/useStandardBottomSheet';\nexport type Y = SheetDiscardGuard;\n",
    blocked: false,
  },
  {
    label: 'the raw keyboard scroller in a sheet',
    filePath: 'src/features/recipes/ui/CookMealSheet.tsx',
    code: `import { x } from '#components/atoms/BottomSheetKeyboardAwareScrollView';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'device storage from a screen',
    filePath: 'src/features/profile/screens/MyReportsScreen.tsx',
    code: `import { x } from '#store/deviceStorage';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'device storage from a feature store',
    filePath: 'src/features/recipes/store/catalogFetchTimes.ts',
    code: `import { x } from '#store/deviceStorage';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'the raw key-value store outside the composition root',
    filePath: 'src/store/resetManager.ts',
    code: `import { x } from '#native/storage/keyValueStore';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "Apollo's useSubscription outside the recovering wrapper",
    filePath: 'src/hooks/apollo/useChangeFeed.ts',
    code: `import { useSubscription as x } from '@apollo/client/react';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "Apollo's useSubscription in the recovering wrapper",
    filePath: 'src/hooks/apollo/useRecoveringSubscription.ts',
    code: `import { useSubscription as x } from '@apollo/client/react';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'the telemetry facade from the store',
    filePath: 'src/store/index.ts',
    code: `import { x } from '#services/telemetry';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'the telemetry facade loaded lazily by the store',
    filePath: 'src/store/index.ts',
    code: "export const y = import('#services/telemetry');\n",
    blocked: false,
  },
  {
    label: 'the consent bridge from the store',
    filePath: 'src/store/index.ts',
    code: `import { x } from '#services/telemetry/telemetryState';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'the telemetry service outside its facade',
    filePath: 'src/services/errorService.ts',
    code: `import { x } from '#services/telemetry/TelemetryService';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'the telemetry service in its facade',
    filePath: 'src/services/telemetry/index.ts',
    code: `import { x } from './TelemetryService';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'a later feature, imported for a value',
    filePath: PANTRY_HOOK,
    code: `import { x } from '#features/recipes/hooks/useRecipeFolders';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a later feature, imported as a TYPE',
    filePath: PANTRY_HOOK,
    code: "import type { X } from '#features/recipes/domain/discovery';\nexport type Y = X;\n",
    blocked: true,
  },
  {
    label: 'a later feature, imported when it is needed',
    filePath: PANTRY_HOOK,
    code: "export const y = () => import('#features/recipes/hooks/useRecipeFolders');\n",
    blocked: true,
  },
  {
    label: 'the last feature, imported by the one before it',
    filePath: TODAY_SCREEN,
    code: `import { x } from '#features/onboarding/manifest';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a later feature, set up by a test',
    filePath: 'src/features/pantry/screens/__tests__/PantryMain.test.tsx',
    code: `import { x } from '#features/recipes/hooks/useRecipeFolders';\n${VALUE_USE}`,
    blocked: false,
  },
];

/** Linted as if `today` had no place in the order. */
const UNLISTED_CASES: Case[] = [
  {
    label: 'a feature the order does not name, importing one it does',
    filePath: TODAY_SCREEN,
    code: `import { x } from '#features/pantry/manifest';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a feature the order does not name, imported by one it does',
    filePath: 'src/features/onboarding/hooks/useCompleteOnboarding.ts',
    code: `import { x } from '#features/today/manifest';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a feature the order does not name, importing its own files',
    filePath: TODAY_SCREEN,
    code: `import { x } from '#features/today/manifest';\n${VALUE_USE}`,
    blocked: false,
  },
];

/**
 * The composed config loads ESM-only graphql-eslint dependencies Jest cannot
 * transform, so it runs in a plain Node process. With `unlisted`, the feature
 * order alone is checked, without that feature in it.
 */
const lint = (cases: Case[], unlisted?: string) => {
  const script = `
    const { ESLint } = require('eslint');
    const { FEATURE_ORDER, featureOrderPolicies } = require('./eslint/boundaries');
    const unlisted = ${JSON.stringify(unlisted ?? null)};
    const policies = featureOrderPolicies(
      FEATURE_ORDER.filter(feature => feature !== unlisted),
    );
    const eslint = new ESLint(
      unlisted
        ? {
            overrideConfig: {
              files: ['src/**/*.{ts,tsx}'],
              rules: {
                'boundaries/dependencies': ['error', { default: 'allow', policies }],
              },
            },
          }
        : {},
    );
    const cases = ${JSON.stringify(cases)};
    (async () => {
      const out = [];
      for (const c of cases) {
        const [result] = await eslint.lintText(c.code, { filePath: c.filePath });
        out.push({
          label: c.label,
          parseError: result.messages.some(m => !m.ruleId),
          blocked: result.messages.some(
            m =>
              m.ruleId === 'boundaries/dependencies' ||
              m.ruleId === 'import/no-restricted-paths',
          ),
        });
      }
      report(out);
    })();
  `;
  return runInNode<
    Array<{
      label: string;
      parseError: boolean;
      blocked: boolean;
    }>
  >(script);
};

describe.each([
  ['the boundary as it ships', CASES, undefined],
  ['a feature missing from the order', UNLISTED_CASES, 'today'],
] as const)('feature API boundary: %s', (_, cases, unlisted) => {
  const results = lint([...cases], unlisted);

  it('parses every case, so none passes vacuously', () => {
    expect(results.filter(r => r.parseError).map(r => r.label)).toEqual([]);
    expect(results).toHaveLength(cases.length);
  });

  it('blocks and allows exactly what the boundary says', () => {
    expect(results.map(r => ({ label: r.label, blocked: r.blocked }))).toEqual(
      cases.map(c => ({ label: c.label, blocked: c.blocked })),
    );
  });
});
