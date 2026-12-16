import React, { type ReactNode } from 'react';
import { act, screen } from '@testing-library/react-native';
import {
  renderHookOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { Text } from '#components/atoms/Text';
import { useAppNavigation } from '../useAppNavigation';

/** The screen the hook runs on, by what it shows. */
function OnScreen({ children }: { children: ReactNode }) {
  return (
    <>
      <Text>The screen</Text>
      {children}
    </>
  );
}

type Setup = NonNullable<Parameters<typeof renderHookOnDevice>[1]>;

const navigationOn = (setup: Setup = {}) =>
  renderHookOnDevice(() => useAppNavigation(), { within: OnScreen, ...setup })
    .result;

/** Whether the screen the hook runs on is still in the stack, shown or not. */
const screenHeld = () =>
  screen.queryByText('The screen', { includeHiddenElements: true }) !== null;

describe('useAppNavigation', () => {
  describe('goBack', () => {
    it('returns to the screen under this one', () => {
      const result = navigationOn({ from: { name: 'Profile' } });

      act(() => {
        result.current.goBack();
      });

      expect(screen.getByText(standInText('Profile'))).toBeVisible();
      expect(screenHeld()).toBe(false);
    });

    // A link that opened the app, or a session end that removed what was under
    // it, leaves the link's screen alone on the stack: its close still leaves.
    it('takes a deep-link screen alone on the stack to the screen the app starts on', () => {
      const result = navigationOn({
        route: { name: 'ResetPassword' },
        screens: { Auth: standIn },
      });

      act(() => {
        result.current.goBack();
      });

      expect(screen.getByText(standInText('Auth'))).toBeVisible();
      expect(screenHeld()).toBe(false);
    });

    it('stays on the screen the app starts on, with nothing under it', () => {
      const result = navigationOn({ route: { name: 'Auth' } });

      act(() => {
        result.current.goBack();
      });

      expect(screen.getByText('The screen')).toBeVisible();
    });
  });

  describe('root-level screen helpers', () => {
    it('toProfile opens Profile', () => {
      const result = navigationOn({ screens: { Profile: standIn } });
      act(() => result.current.toProfile());
      expect(screen.getByText(standInText('Profile'))).toBeVisible();
    });

    it('toNotifications opens Notifications on NotificationList', () => {
      const result = navigationOn({ screens: { Notifications: standIn } });
      act(() => result.current.toNotifications());
      expect(
        screen.getByText(
          standInText('Notifications', { screen: 'NotificationList' }),
        ),
      ).toBeVisible();
    });

    // Two distinct ImageCrop routes: the root-level one used by the profile
    // photo flow, and Onboarding's own copy so cropping mid-onboarding stays
    // inside that flow.
    it('toImageCrop opens the root-level ImageCrop', () => {
      const result = navigationOn({ screens: { ImageCrop: standIn } });
      const imageFile = { uri: 'file://photo.jpg', fileName: 'photo.jpg' };

      act(() => result.current.toImageCrop({ imageFile }));

      expect(
        screen.getByText(standInText('ImageCrop', { imageFile })),
      ).toBeVisible();
    });
  });

  describe('nested-stack helpers', () => {
    // Popping back to the tabs, never a second `Home` over a modal.
    it.each([
      ['toPantryMain', 'Pantry'],
      ['toShoppingListMain', 'ShoppingList'],
    ] as const)('%s pops back to the Home > %s tab', (helper, tab) => {
      const result = navigationOn({
        from: { name: 'Home' },
        route: { name: 'RecipeDetail', params: { recipeId: 'r1' } },
      });

      act(() => result.current[helper]());

      expect(
        screen.getByText(standInText('Home', { screen: tab })),
      ).toBeVisible();
      expect(screenHeld()).toBe(false);
    });

    it('toBarcode opens Barcode on BarcodeScanner with params', () => {
      const result = navigationOn({ screens: { Barcode: standIn } });
      const source: 'shoppingList' = 'shoppingList';
      const params = { source, shoppingListId: 'sl1' };
      act(() => result.current.toBarcode(params));
      expect(
        screen.getByText(
          standInText('Barcode', { screen: 'BarcodeScanner', params }),
        ),
      ).toBeVisible();
    });
  });

  // Every feature's detail screens are registered as siblings of `Home` via
  // their own `*Screens` group (e.g. features/pantry/screens/registration.ts),
  // so the facade opens each of them from the root.
  describe('feature detail helpers', () => {
    it('toPantryItem opens PantryItem with params', () => {
      const result = navigationOn({ screens: { PantryItem: standIn } });
      act(() => result.current.toPantryItem({ itemId: 'p1' }));
      expect(
        screen.getByText(standInText('PantryItem', { itemId: 'p1' })),
      ).toBeVisible();
    });

    it('toPantryItemDetail opens PantryItemDetail with itemId', () => {
      const result = navigationOn({ screens: { PantryItemDetail: standIn } });
      act(() => result.current.toPantryItemDetail({ itemId: 'item-1' }));
      expect(
        screen.getByText(standInText('PantryItemDetail', { itemId: 'item-1' })),
      ).toBeVisible();
    });

    it('toNutritionScreen opens NutritionScreen with full params', () => {
      const result = navigationOn({ screens: { NutritionScreen: standIn } });
      const params = {
        itemId: 'i1',
        itemName: 'Apple',
        nutritionFacts: {
          calories: 52,
          totalFat: 0.2,
          saturatedFat: null,
          transFat: null,
          cholesterol: null,
          sodium: 1,
          totalCarbs: 14,
          dietaryFiber: 2.4,
          totalSugars: 10,
          addedSugars: null,
          protein: 0.3,
          vitaminD: null,
          calcium: 6,
          iron: 0.1,
          potassium: 107,
          servingSize: 100,
          servingUnitText: 'g',
        },
      };
      act(() => result.current.toNutritionScreen(params));
      expect(
        screen.getByText(standInText('NutritionScreen', params)),
      ).toBeVisible();
    });

    it('toShoppingListItemDetail opens ItemDetail', () => {
      const result = navigationOn({ screens: { ItemDetail: standIn } });
      act(() =>
        result.current.toShoppingListItemDetail({
          listId: 'l1',
          itemId: 'i1',
        }),
      );
      expect(
        screen.getByText(
          standInText('ItemDetail', { listId: 'l1', itemId: 'i1' }),
        ),
      ).toBeVisible();
    });

    // A single root-level RecipeDetail serves all three tabs that open it, so
    // its own "open the fork I just made" / "edit this recipe" actions stay
    // wherever the user opened it from instead of jumping to a fixed tab.
    it('RecipeDetail and its edit action open from the root', () => {
      const result = navigationOn({
        screens: { RecipeDetail: standIn, RecipeEdit: standIn },
      });

      act(() => result.current.toRecipeDetail({ recipeId: 'r1' }));
      expect(
        screen.getByText(standInText('RecipeDetail', { recipeId: 'r1' })),
      ).toBeVisible();
      act(() => result.current.toRecipeEdit({ recipeId: 'r1' }));

      expect(
        screen.getByText(standInText('RecipeEdit', { recipeId: 'r1' })),
      ).toBeVisible();
    });
  });

  describe('auth helpers', () => {
    it('toLogin opens Auth on Login', () => {
      const result = navigationOn({ screens: { Auth: standIn } });
      act(() => result.current.toLogin());
      expect(
        screen.getByText(standInText('Auth', { screen: 'Login' })),
      ).toBeVisible();
    });

    // Neither the link nor a signed-out flow under it stays: one `Auth`, on Login.
    it('replaceWithLogin leaves the root holding only Auth > Login', () => {
      const result = navigationOn({
        from: { name: 'Profile' },
        route: { name: 'ResetPassword' },
        screens: { Auth: standIn },
      });

      act(() => result.current.replaceWithLogin());

      expect(
        screen.getByText(standInText('Auth', { screen: 'Login' })),
      ).toBeVisible();
      expect(
        screen.queryByText(standInText('Profile'), {
          includeHiddenElements: true,
        }),
      ).toBeNull();
      expect(screenHeld()).toBe(false);
    });
  });

  it("exposes the screen's own navigation object as an escape hatch", () => {
    const result = navigationOn({ screens: { Profile: standIn } });

    act(() => result.current.navigation.navigate('Profile'));

    expect(screen.getByText(standInText('Profile'))).toBeVisible();
  });
});
