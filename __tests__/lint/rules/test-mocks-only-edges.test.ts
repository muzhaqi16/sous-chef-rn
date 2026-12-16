import { testRule } from '#/test-utils/eslintRuleTester';

testRule('test-mocks-only-edges', {
  valid: [
    // Edges: native modules, the device adapters, the clock.
    "jest.mock('react-native-permissions');",
    "jest.mock('#hooks/performance/useScreenTransition');",
    "jest.mock('#native/storage/mmkv');",
    "jest.mock('#services/toastService');",
    "jest.mock('#utils/environment');",
    'jest.useFakeTimers();',
    "const actual = jest.requireActual('react-native');",
    "const tabs = jest.requireActual('@react-navigation/bottom-tabs');",
    "jest.unmock('#features/pantry/hooks/usePantryItems');",
    // A transport mock is test-fakes-edges' finding, not this rule's.
    "jest.mock('#features/pantry/graphql/pantry.generated');",
    "jest.mock('#apollo/pendingWrites/useLocalWrite');",
    // A module named some other way than by a literal.
    'jest.mock(modulePath);',
    "import { usePantryItems } from '#features/pantry/hooks/usePantryItems';",
  ],
  invalid: [
    // React Navigation runs for real.
    {
      code: "jest.mock('@react-navigation/native', () => ({}));",
      errors: ['navigationLibrary'],
    },
    {
      code: "jest.doMock('@react-navigation/bottom-tabs');",
      errors: ['navigationLibrary'],
    },
    {
      code: "const nav = jest.requireMock('@react-navigation/native');",
      errors: ['navigationLibrary'],
    },
    {
      code: "jest.mock('#hooks/navigation/useAppNavigation');",
      errors: ['appModule'],
    },
    {
      code: "jest.mock('#features/pantry/hooks/usePantryItems');",
      errors: ['appModule'],
    },
    {
      code: "jest.mock('#features/pantry/ui/PackageContentsFields', () => ({}));",
      errors: ['appModule'],
    },
    {
      code: "jest.mock('#entities/pantryItem/pantryItemData');",
      errors: ['appModule'],
    },
    {
      code: "jest.mock('#hooks/settings/useMoney', () => ({ useMoney: () => null }));",
      errors: ['appModule'],
    },
    {
      code: "jest.doMock('#hooks/data/useDataState');",
      errors: ['appModule'],
    },
    {
      code: "const actual = jest.requireActual('#hooks/settings/useMoney');",
      errors: ['appModule'],
    },
    {
      code: "const mocked = jest.requireMock('#features/recipes/hooks/useRecipe');",
      errors: ['appModule'],
    },
    {
      code: "const auto = jest.createMockFromModule('#entities/account/accountRow');",
      errors: ['appModule'],
    },
    // A relative path resolves to the same module.
    {
      code: "jest.mock('./src/features/pantry/components/BatchListItem');",
      errors: ['appModule'],
    },
    {
      code: "jest.mock('#features/pantry/hooks/usePantryItems', () => ({\n  ...jest.requireActual('#features/pantry/hooks/usePantryItems'),\n}));",
      errors: ['appModule', 'appModule'],
    },
  ],
});
