import React from 'react';
import type { StaticParamList } from '@react-navigation/native';
import {
  createNativeStackNavigator,
  createNativeStackScreen,
} from '@react-navigation/native-stack';
import { stackScreenOptions } from '#navigation/stackScreenOptions';
import { ListLeftOff } from '#features/mealPlan/ui/ListLeftOff';
import { ListStockCheck } from '#features/mealPlan/ui/ListStockCheck';
import { GoneOffer } from '#features/pantry/ui/GoneOffer';
import { ShoppingListMain } from '#features/shoppingList/screens/ShoppingListMain';
import { topInsetScreenLayout } from '#navigation/layouts/TopInsetLayout';

/** The list with the pantry's offer and the plan's row and check, as props: see `composedScreens.tsx`. */
const ShoppingListMainScreen: React.FC = () => (
  <ShoppingListMain
    AddOffer={GoneOffer}
    LeftOff={ListLeftOff}
    StockCheck={ListStockCheck}
  />
);

// Single-screen stack — see PantryStack for why detail screens live at the
// root instead (features/shoppingList/screens/registration.ts).
export const ShoppingListStack = createNativeStackNavigator({
  screenOptions: ({ theme }) => stackScreenOptions(theme),
  screenLayout: topInsetScreenLayout,
  screens: {
    ShoppingListMain: createNativeStackScreen({
      screen: ShoppingListMainScreen,
      // `:listId?` selects a specific list on open (souschef://shopping/{listId});
      // bare `shopping` opens the last-selected list.
      linking: 'shopping/:listId?',
    }),
  },
});

export type ShoppingListStackParams = StaticParamList<typeof ShoppingListStack>;
