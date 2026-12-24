import React from 'react';
import { createNativeStackScreen } from '@react-navigation/native-stack';
import { AddToMealPlanSheet } from '#features/mealPlan/ui/AddToMealPlanSheet/AddToMealPlanSheet';
import { PantryItemDetail } from '#features/pantry/screens/PantryItemDetail';
import { RecipeDetail } from '#features/recipes/screens/RecipeDetail';
import { PantryItemRecipesSection } from '#features/recipes/ui/PantryItemRecipesSection';
import { detailScreenOptions } from './detailScreenOptions';
import { edgeToEdgeScreenLayout } from './layouts/TopInsetLayout';

const PantryItemDetailScreen: React.FC<
  Omit<React.ComponentProps<typeof PantryItemDetail>, 'RecipesSection'>
> = props => (
  <PantryItemDetail {...props} RecipesSection={PantryItemRecipesSection} />
);

const RecipeDetailScreen: React.FC<
  Omit<React.ComponentProps<typeof RecipeDetail>, 'AddToMealPlanSheet'>
> = props => (
  <RecipeDetail {...props} AddToMealPlanSheet={AddToMealPlanSheet} />
);

/**
 * Screens that show a later feature's UI, which each takes as a prop, since a
 * feature imports none after it (`FEATURE_ORDER`, `eslint/boundaries.js`).
 * Siblings of `Home`. ONE `RecipeDetail` serves every tab that opens it; being
 * root-level keeps its own navigation from jumping to a fixed tab.
 */
export const composedScreens = {
  PantryItemDetail: createNativeStackScreen({
    screen: PantryItemDetailScreen,
    // Hero screen: it draws under the status bar itself.
    layout: edgeToEdgeScreenLayout,
    options: detailScreenOptions,
    linking: null,
  }),
  RecipeDetail: createNativeStackScreen({
    screen: RecipeDetailScreen,
    layout: edgeToEdgeScreenLayout,
    options: detailScreenOptions,
    linking: null,
  }),
};
