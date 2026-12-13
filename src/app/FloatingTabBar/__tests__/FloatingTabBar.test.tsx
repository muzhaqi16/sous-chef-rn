// React Navigation officially recommends testing navigation-dependent components
// against a REAL navigator rather than fabricating `state` / `descriptors` /
// `navigation` props (https://reactnavigation.org/docs/testing/). Doing so here
// gives FloatingTabBar real, fully-typed props — no casts, no hand-rolled mocks.
//
// Two opt-outs from the global test setup are required:
//  1. `jest.unmock('@react-navigation/native')` — the global mock stubs
//     NavigationContainer to `({children}) => children`, which stops a real
//     navigator from registering.
//  2. Override the repo's `react-native-safe-area-context` mock with the
//     library's official one. The repo mock exposes a fake `SafeAreaInsetsContext`
//     (a plain object), but react-navigation v8's `SafeAreaProviderCompat` calls
//     `React.use(SafeAreaInsetsContext)`, and `use()` only accepts a real Context.
jest.unmock('@react-navigation/native');
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

import React from 'react';
import { toastService } from '#services/toastService';
import { t } from '#i18n';

// RN's `useWindowDimensions` export is a getter over this module.
const mockWindow = { width: 411, height: 915, scale: 2, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));
import type { StyleProp, ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { NavigationContainer } from '@react-navigation/native';
import {
  createBottomTabNavigator,
  type BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import { FloatingTabBar } from '../FloatingTabBar';
import type { TabAppearance } from '#features/types';
import { useStore } from '#store';
import { TAB_BAR_HEIGHT, getTabBarBottomOffset } from '#constants/layout';
import { withTiming } from 'react-native-reanimated';
import { SHEET } from '#constants/animations';
import { HapticService } from '#services/haptic/HapticService';
import { kitTestIDs } from '#components/testIDs';
import {
  TabBarActionsProvider,
  useTabBarSetters,
  useTabBarState,
  type TabBarAddAction,
} from '#context/TabBarActionsContext';

const DEFAULT_ROUTES = ['Pantry', 'ShoppingList', 'Recipe', 'MealPlan'];

// A fixture rather than the real `TAB_APPEARANCE`: importing `#features/registry`
// pulls in every tab's stack and therefore every screen in the app, which is
// both slow and circular here. That the real bar shows the manifests' tabs is
// asserted in `src/navigation/stacks/__tests__/HomeTabs.test.tsx`, which
// already mounts the navigator; this suite is about the bar's behaviour given
// an appearance map, whatever it contains.
const TAB_APPEARANCE: TabAppearance = {
  Pantry: {
    icon: { active: 'home', inactive: 'home-outline' },
    mainScreen: 'PantryMain',
    titleKey: 'labels.pantry',
  },
  ShoppingList: {
    icon: { active: 'list', inactive: 'list-outline' },
    mainScreen: 'ShoppingListMain',
    titleKey: 'navigation.tabs.shoppingList',
  },
  Recipe: {
    icon: { active: 'book', inactive: 'book-outline' },
    mainScreen: 'RecipeMain',
    titleKey: 'labels.recipes',
  },
  MealPlan: {
    icon: { active: 'calendar', inactive: 'calendar-outline' },
    mainScreen: 'MealPlanMain',
    titleKey: 'navigation.tabs.mealPlan',
  },
};

const Tab = createBottomTabNavigator();

// Each screen renders identifiable text so navigation results are observable.
const makeScreen = (name: string) => () => <Text>{`${name} screen`}</Text>;

type ScreenListeners = React.ComponentProps<
  typeof Tab.Navigator
>['screenListeners'];

// The real `navigation` object passed to the tab bar — captured so tests that
// assert exact `navigate` call shapes can spy on it.
let tabBarNavigation: BottomTabBarProps['navigation'];

/** Puts a tab's add menu up, as the tab's screen does. */
function AddMenuOf({
  tab,
  actions,
}: {
  tab: string;
  actions: readonly TabBarAddAction[];
}) {
  const { setAddMenu } = useTabBarSetters();
  React.useEffect(() => {
    setAddMenu(tab, actions);
  }, [setAddMenu, tab, actions]);
  return null;
}

/** The tab the bar recorded as active, as the provider holds it. */
function ActiveTab() {
  const { activeTab } = useTabBarState();
  return <Text testID="active-tab">{activeTab}</Text>;
}

function renderTabBar(
  options: {
    routeNames?: string[];
    initialRouteName?: string;
    screenListeners?: ScreenListeners;
    menu?: readonly TabBarAddAction[];
  } = {},
) {
  const routeNames = options.routeNames ?? DEFAULT_ROUTES;
  const initial = options.initialRouteName ?? routeNames[0] ?? '';
  return render(
    <TabBarActionsProvider>
      {options.menu ? <AddMenuOf tab={initial} actions={options.menu} /> : null}
      <ActiveTab />
      <NavigationContainer>
        <Tab.Navigator
          initialRouteName={options.initialRouteName}
          screenOptions={{ headerShown: false }}
          screenListeners={options.screenListeners}
          tabBar={props => {
            tabBarNavigation = props.navigation;
            return <FloatingTabBar {...props} tabs={TAB_APPEARANCE} />;
          }}
        >
          {routeNames.map(name => (
            <Tab.Screen key={name} name={name} component={makeScreen(name)} />
          ))}
        </Tab.Navigator>
      </NavigationContainer>
    </TabBarActionsProvider>,
  );
}

const flat = (style: StyleProp<ViewStyle>): ViewStyle =>
  StyleSheet.flatten(style) ?? {};

/** The bar's least height: enlarged text grows it past this. */
const barHeight = () =>
  flat(screen.getByTestId(kitTestIDs.tabBar).props.style).minHeight;

/** The add button's positioned container: its nearest ancestor with a `bottom`. */
const addButtonBottom = () => {
  let current = screen.getByTestId(kitTestIDs.tabBarAddButton).parent;
  while (current) {
    const { bottom } = flat(current.props.style);
    if (typeof bottom === 'number') return bottom;
    current = current.parent;
  }
  throw new Error('no add button ancestor declares a bottom');
};

describe('FloatingTabBar', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('renders with testID tab-bar', () => {
    renderTabBar();
    expect(screen.getByTestId(kitTestIDs.tabBar)).toBeTruthy();
  });

  it('renders all tab items', () => {
    renderTabBar();
    expect(screen.getByTestId(kitTestIDs.tab('Pantry'))).toBeTruthy();
    expect(screen.getByTestId(kitTestIDs.tab('ShoppingList'))).toBeTruthy();
    expect(screen.getByTestId(kitTestIDs.tab('Recipe'))).toBeTruthy();
    expect(screen.getByTestId(kitTestIDs.tab('MealPlan'))).toBeTruthy();
  });

  it('renders add button when showAddButton is true', () => {
    renderTabBar();
    expect(screen.getByTestId(kitTestIDs.tabBarAddButton)).toBeTruthy();
  });

  it('renders no add button on a tab that has none', () => {
    renderTabBar({ routeNames: ['Profile'] });
    expect(screen.queryByTestId(kitTestIDs.tabBarAddButton)).toBeNull();
  });

  describe('with an add menu', () => {
    const entry = (key: string): TabBarAddAction => ({
      key,
      label: key,
      icon: 'add',
      onPress: jest.fn(),
      testID: `entry-${key}`,
    });
    const addButton = () => screen.getByTestId(kitTestIDs.tabBarAddButton);
    const menuReadsOpen = () =>
      addButton().props.accessibilityLabel === t('labels.close');

    it('opens the menu instead of running a handler, and closes it again', async () => {
      const menu = [entry('Link'), entry('Photo')];
      const user = userEvent.setup();
      renderTabBar({ menu });

      await user.press(addButton());
      expect(menuReadsOpen()).toBe(true);
      expect(menu[0]?.onPress).not.toHaveBeenCalled();

      await user.press(addButton());
      expect(menuReadsOpen()).toBe(false);
    });

    it('shows the entries while open and runs a picked one, closing', async () => {
      const link = entry('Link');
      const user = userEvent.setup();
      renderTabBar({ menu: [link, entry('Photo')] });

      await user.press(addButton());
      await user.press(screen.getByTestId('entry-Link'));

      expect(link.onPress).toHaveBeenCalledTimes(1);
      expect(menuReadsOpen()).toBe(false);
    });

    // The `+` rotates on an under-damped spring; a scrim on that spring would
    // swing past open and back, flickering until it settled.
    it('fades its scrim in on a timing, never the spring the + turns on', async () => {
      renderTabBar({ menu: [entry('Link'), entry('Photo')] });

      await userEvent.setup().press(addButton());

      expect(withTiming).toHaveBeenCalledWith(1, {
        duration: SHEET.BACKDROP_FADE_IN,
      });
    });

    it('runs a menu of one directly', async () => {
      const only = entry('Write it myself');
      renderTabBar({ menu: [only] });

      await userEvent.setup().press(addButton());

      expect(only.onPress).toHaveBeenCalledTimes(1);
      expect(menuReadsOpen()).toBe(false);
    });

    it('says why a menu of one cannot run, and runs nothing', async () => {
      const only = { ...entry('Link'), disabledReason: 'Needs a connection' };
      renderTabBar({ menu: [only] });

      await userEvent.setup().press(addButton());

      expect(toastService.info).toHaveBeenCalledWith('Needs a connection');
      expect(only.onPress).not.toHaveBeenCalled();
    });
  });

  it('navigates to the tab on press', async () => {
    const user = userEvent.setup();
    renderTabBar();
    expect(screen.getByText('Pantry screen')).toBeTruthy();

    await user.press(screen.getByTestId(kitTestIDs.tab('ShoppingList')));

    // tabPress emits + (not prevented) navigates → the target screen mounts.
    expect(screen.getByText('ShoppingList screen')).toBeTruthy();
  });

  it('navigates without stack reset when switching to unfocused tab', async () => {
    const user = userEvent.setup();
    renderTabBar();
    const navigateSpy = jest.spyOn(tabBarNavigation, 'navigate');

    await user.press(screen.getByTestId(kitTestIDs.tab('Recipe')));

    // Switching tabs navigates by name only — no nested-screen reset payload.
    expect(navigateSpy).toHaveBeenCalledWith('Recipe');
  });

  it('resets stack to root when re-tapping focused tab', async () => {
    const user = userEvent.setup();
    renderTabBar({ initialRouteName: 'Recipe' });
    const navigateSpy = jest.spyOn(tabBarNavigation, 'navigate');

    await user.press(screen.getByTestId(kitTestIDs.tab('Recipe')));

    expect(navigateSpy).toHaveBeenCalledWith('Recipe', {
      screen: 'RecipeMain',
      initial: false,
    });
  });

  it('does not navigate when the tabPress event is prevented', async () => {
    const user = userEvent.setup();
    renderTabBar({
      screenListeners: { tabPress: e => e.preventDefault() },
    });
    const navigateSpy = jest.spyOn(tabBarNavigation, 'navigate');

    await user.press(screen.getByTestId(kitTestIDs.tab('ShoppingList')));

    // Stays on the original screen; the prevented event blocks navigation.
    expect(screen.getByText('Pantry screen')).toBeTruthy();
    expect(screen.queryByText('ShoppingList screen')).toBeNull();
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('records the active tab on mount', () => {
    renderTabBar();
    expect(screen.getByTestId('active-tab')).toHaveTextContent('Pantry');
  });

  it('renders every route, plus the floating add button', () => {
    renderTabBar();
    // One row holds every tab; the button is a sibling of the bar, not a
    // member of the row, so the tab count cannot shift it.
    expect(screen.getByTestId(kitTestIDs.tab('Pantry'))).toBeTruthy();
    expect(screen.getByTestId(kitTestIDs.tab('ShoppingList'))).toBeTruthy();
    expect(screen.getByTestId(kitTestIDs.tab('Recipe'))).toBeTruthy();
    expect(screen.getByTestId(kitTestIDs.tab('MealPlan'))).toBeTruthy();
    expect(screen.getByTestId(kitTestIDs.tabBarAddButton)).toBeTruthy();
  });

  it('triggers HapticService.selection on tab press', async () => {
    const user = userEvent.setup();
    const felt = jest.spyOn(HapticService, 'selection');
    renderTabBar();

    await user.press(screen.getByTestId(kitTestIDs.tab('Recipe')));
    expect(felt).toHaveBeenCalled();
  });

  it('navigates to a non-mainScreen tab (Profile) on press', async () => {
    const user = userEvent.setup();
    renderTabBar({
      routeNames: ['Pantry', 'ShoppingList', 'Recipe', 'Profile'],
    });

    await user.press(screen.getByTestId(kitTestIDs.tab('Profile')));

    expect(screen.getByText('Profile screen')).toBeTruthy();
  });

  it('does not navigate to Profile when already focused', async () => {
    const user = userEvent.setup();
    renderTabBar({
      routeNames: ['Pantry', 'ShoppingList', 'Recipe', 'Profile'],
      initialRouteName: 'Profile',
    });
    const navigateSpy = jest.spyOn(tabBarNavigation, 'navigate');

    await user.press(screen.getByTestId(kitTestIDs.tab('Profile')));

    // Profile is focused and not in the mainScreen map → no navigation.
    expect(screen.getByTestId('active-tab')).toHaveTextContent('Profile');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  describe('height', () => {
    afterEach(() => {
      useStore.setState({ showNavigationLabels: true });
    });

    it('shows the tab labels, and hides them when asked', () => {
      renderTabBar();
      const pantryTab = () =>
        within(screen.getByTestId(kitTestIDs.tab('Pantry')));
      expect(pantryTab().getByText(t('labels.pantry'))).toBeTruthy();

      act(() => {
        useStore.setState({ showNavigationLabels: false });
      });

      expect(pantryTab().queryByText(t('labels.pantry'))).not.toBeOnTheScreen();
    });

    it('draws every label at one size: the largest at which the widest fits its tab', () => {
      renderTabBar();
      const labels = [
        { route: 'Pantry', key: 'labels.pantry', width: 40 },
        {
          route: 'ShoppingList',
          key: 'navigation.tabs.shoppingList',
          width: 30,
        },
        { route: 'Recipe', key: 'labels.recipes', width: 120 },
        { route: 'MealPlan', key: 'navigation.tabs.mealPlan', width: 35 },
      ] as const;
      const shown = labels.map(({ route, key }) =>
        within(screen.getByTestId(kitTestIDs.tab(route))).getByText(t(key)),
      );
      const fontSizeOf = (index: number) => {
        const label = shown[index];
        if (!label) throw new Error(`no label ${index}`);
        return StyleSheet.flatten(label.props.style)?.fontSize;
      };
      const fullSize = fontSizeOf(0);

      // Each tab gives its label 60 wide; "Recipes" needs 120 at full size.
      labels.forEach(({ route, key, width }, index) => {
        const label = shown[index];
        if (!label) throw new Error(`no label ${index}`);
        fireEvent(label, 'layout', { nativeEvent: { layout: { width: 60 } } });
        const fullWidth = within(screen.getByTestId(kitTestIDs.tab(route)))
          .getAllByText(t(key), { includeHiddenElements: true })
          .find(text => text !== label);
        if (!fullWidth) throw new Error(`no full-width ${route} label`);
        fireEvent(fullWidth, 'layout', { nativeEvent: { layout: { width } } });
      });

      expect(typeof fullSize).toBe('number');
      const sizes = labels.map((_, index) => fontSizeOf(index));
      expect(new Set(sizes).size).toBe(1);
      expect(sizes[0]).toBe(Number(fullSize) / 2);
    });

    it('keeps its height when labels are hidden, and the add button stays put', () => {
      renderTabBar();
      expect(barHeight()).toBe(TAB_BAR_HEIGHT);
      const labelledBottom = addButtonBottom();

      act(() => {
        useStore.setState({ showNavigationLabels: false });
      });

      expect(barHeight()).toBe(TAB_BAR_HEIGHT);
      expect(addButtonBottom()).toBe(labelledBottom);
    });
  });

  describe('orientation', () => {
    const withWindow = (width: number, height: number) => {
      mockWindow.width = width;
      mockWindow.height = height;
    };
    const barBottom = getTabBarBottomOffset(0);

    afterEach(() => {
      withWindow(411, 915);
    });

    it('floats the + above the bar in portrait', () => {
      withWindow(411, 915);
      renderTabBar();

      expect(addButtonBottom()).toBeGreaterThanOrEqual(
        barBottom + TAB_BAR_HEIGHT,
      );
    });

    it('lifts the + above a bar a wrapped label grew', () => {
      withWindow(411, 915);
      renderTabBar();
      const atLeastHeight = addButtonBottom();

      fireEvent(screen.getByTestId(kitTestIDs.tabBar), 'layout', {
        nativeEvent: {
          layout: { x: 0, y: 0, width: 400, height: TAB_BAR_HEIGHT + 30 },
        },
      });

      expect(addButtonBottom()).toBe(atLeastHeight + 30);
    });

    it('keeps the + in the bar’s row in landscape, so the chrome is one row tall', () => {
      withWindow(915, 411);
      renderTabBar();

      expect(addButtonBottom()).toBeGreaterThanOrEqual(barBottom);
      expect(addButtonBottom()).toBeLessThan(barBottom + TAB_BAR_HEIGHT);
    });
  });
});
