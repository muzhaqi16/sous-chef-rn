jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackScreen: <T>(config: T): T => config,
}));

import { expectDeclaresLinkingIntent } from '#/test-utils/screenRegistration';
import { shoppingListDetailScreens } from '../registration';

describe('shoppingListDetailScreens', () => {
  it('registers every shopping list detail screen', () => {
    expect(Object.keys(shoppingListDetailScreens).sort()).toEqual([
      'EditItem',
      'ItemDetail',
      'ListBudget',
      'ListSettings',
      'PurchaseHistory',
      'ShareList',
      'StoreMode',
      'StoreSavingsItems',
    ]);
  });

  it('every screen declares an explicit linking intent', () => {
    expectDeclaresLinkingIntent(shoppingListDetailScreens);
  });
});
