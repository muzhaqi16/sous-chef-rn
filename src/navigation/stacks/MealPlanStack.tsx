import type { StaticParamList } from '@react-navigation/native';
import {
  createNativeStackNavigator,
  createNativeStackScreen,
} from '@react-navigation/native-stack';
import { stackScreenOptions } from '#navigation/stackScreenOptions';
import { MealPlanMain } from '#features/mealPlan/screens/MealPlanMain';
import { topInsetScreenLayout } from '#navigation/layouts/TopInsetLayout';

// Single-screen stack — see PantryStack for why detail screens live at the
// root instead (features/mealPlan/screens/registration.ts).
export const MealPlanStack = createNativeStackNavigator({
  screenOptions: ({ theme }) => stackScreenOptions(theme),
  screenLayout: topInsetScreenLayout,
  screens: {
    MealPlanMain: createNativeStackScreen({
      screen: MealPlanMain,
      linking: 'meal-plan',
    }),
  },
});

export type MealPlanStackParams = StaticParamList<typeof MealPlanStack>;
