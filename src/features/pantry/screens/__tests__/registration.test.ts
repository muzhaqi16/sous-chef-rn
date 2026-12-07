// `createNativeStackScreen` is an identity helper over the config object, so
// each entry can be inspected directly as its raw `{ screen, options, linking }`.
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackScreen: <T>(config: T): T => config,
}));

import { expectDeclaresLinkingIntent } from '#/test-utils/screenRegistration';
import { pantryDetailScreens } from '../registration';

describe('pantryDetailScreens', () => {
  it('registers every pantry detail screen', () => {
    expect(Object.keys(pantryDetailScreens).sort()).toEqual([
      'FilteredPantryItems',
      'NutritionScreen',
      'PantryAnalytics',
      'PantryBatchHistory',
      'PantryItem',
      'PantryItemDetail',
      'PantrySettings',
      'PantryUsageHistory',
    ]);
  });

  it('every screen declares an explicit linking intent', () => {
    expectDeclaresLinkingIntent(pantryDetailScreens);
  });
});
