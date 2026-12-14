import React from 'react';
import { View } from 'react-native';
import type { StaticParamList } from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';
import {
  createBottomTabNavigator,
  createBottomTabScreen,
  type BottomTabNavigationOptions,
} from '@react-navigation/bottom-tabs';
import { TAB_APPEARANCE } from '#features/registry';
import { PantryStack } from '#navigation/stacks/PantryStack';
import { TodayStack } from '#navigation/stacks/TodayStack';
import { ShoppingListStack } from '#navigation/stacks/ShoppingListStack';
import { RecipeStack } from '#navigation/stacks/RecipeStack';
import { MealPlanStack } from '#navigation/stacks/MealPlanStack';
import {
  TabBarActionsProvider,
  useTabBarState,
} from '#context/TabBarActionsContext';
import { FloatingTabBar } from '#app/FloatingTabBar/FloatingTabBar';
import { TabQueryScope } from '#app/TabQueryScope';

function HomeTabsLayout({ children }: { children: React.ReactNode }) {
  return (
    <TabBarActionsProvider>
      <View style={styles.layout}>{children}</View>
    </TabBarActionsProvider>
  );
}

// The open add menu is the page: the screen it covers leaves the screen
// reader's reach until it closes.
function BehindAddMenu({ children }: { children: React.ReactNode }) {
  const { isAddMenuOpen } = useTabBarState();
  return (
    <View
      style={styles.screen}
      importantForAccessibility={isAddMenuOpen ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={isAddMenuOpen}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create(theme => ({
  layout: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  screen: {
    flex: 1,
  },
}));

// A literal, not a map built from the registry: react-navigation infers per-tab
// param types only from a literal shape, and a dynamic object collapses all four
// stacks to one generic type. Everything else about a tab comes from its
// feature's manifest, and `HomeTabs.test.tsx` asserts the tab bar shows
// `TAB_FEATURES`, in order. `TAB_APPEARANCE` is passed DOWN because
// `FloatingTabBar` is kit code and must not import a feature; this file is the
// composition root.
export const HomeTabs = createBottomTabNavigator({
  tabBar: props => <FloatingTabBar {...props} tabs={TAB_APPEARANCE} />,
  layout: HomeTabsLayout,
  screenLayout: ({ children, route }) => (
    <TabQueryScope tab={route.name}>
      <BehindAddMenu>{children}</BehindAddMenu>
    </TabQueryScope>
  ),
  screenOptions: {
    headerShown: false,
    tabBarHideOnKeyboard: true,
    lazy: true,
    // The most repeated transition in the app; a hard swap reads as cheap.
    animation: 'fade',
    // Keeps a blurred tab's queries and animations running rather than re-running
    // every effect synchronously on resume — see `.claude/rules/navigation.md`.
    inactiveBehavior: 'none',
  } satisfies BottomTabNavigationOptions & { inactiveBehavior: 'none' },
  screens: {
    Today: createBottomTabScreen({ screen: TodayStack }),
    Pantry: createBottomTabScreen({ screen: PantryStack }),
    ShoppingList: createBottomTabScreen({ screen: ShoppingListStack }),
    Recipe: createBottomTabScreen({ screen: RecipeStack }),
    MealPlan: createBottomTabScreen({ screen: MealPlanStack }),
  },
});

export type HomeTabsParams = StaticParamList<typeof HomeTabs>;
