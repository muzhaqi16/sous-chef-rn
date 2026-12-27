import React from 'react';
import { toastService } from '#services/toastService';
import { t } from '#i18n';

// RN's `useWindowDimensions` export is a getter over this module.
const mockWindow = { width: 411, height: 915, scale: 2, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));
import { PixelRatio, type StyleProp, type ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { CommonActions } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { navigationRef } from '#services/NavigationService';
import { renderScreenOnDevice } from '#/test-utils/builders/renderOnDevice';
import { FloatingTabBar } from '../FloatingTabBar';
import type { TabAppearance } from '#features/types';
import { setNavigationLabelsShown } from '#store/displaySettings';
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

// Each screen renders identifiable text so navigation results are observable.
const makeScreen = (name: string) => () => <Text>{`${name} screen`}</Text>;

/**
 * A tab as the app's are: a stack whose root is the tab's main screen, and a
 * detail screen it can push. A tab with no main screen is the screen alone.
 */
const tabScreen = (name: string) => {
  const main = TAB_APPEARANCE[name]?.mainScreen;
  return main
    ? createNativeStackNavigator({
        screenOptions: { headerShown: false },
        screens: {
          [main]: makeScreen(name),
          Detail: makeScreen(`${name} detail`),
        },
      })
    : makeScreen(name);
};

/** Opens `tab`'s detail screen, as a row in the tab would push it. */
const openDetail = (tab: string) => {
  act(() => {
    navigationRef.dispatch(
      CommonActions.navigate('Tabs', {
        screen: tab,
        params: { screen: 'Detail' },
      }),
    );
  });
};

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
    /** Something listening prevents every tab press. */
    pressPrevented?: boolean;
    menu?: readonly TabBarAddAction[];
  } = {},
) {
  const routeNames = options.routeNames ?? DEFAULT_ROUTES;
  const initial = options.initialRouteName ?? routeNames[0] ?? '';
  const menu = options.menu;
  // The provider sits in the navigator's layout, as `HomeTabs` mounts it.
  const Tabs = createBottomTabNavigator({
    initialRouteName: initial,
    screenOptions: { headerShown: false },
    ...(options.pressPrevented && {
      screenListeners: { tabPress: event => event.preventDefault() },
    }),
    layout: ({ children }) => (
      <TabBarActionsProvider>
        {menu ? <AddMenuOf tab={initial} actions={menu} /> : null}
        <ActiveTab />
        {children}
      </TabBarActionsProvider>
    ),
    tabBar: props => <FloatingTabBar {...props} tabs={TAB_APPEARANCE} />,
    screens: Object.fromEntries(
      routeNames.map(name => [name, tabScreen(name)]),
    ),
  });
  return renderScreenOnDevice(Tabs, { name: 'Tabs' });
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

    it('opens the menu over the bar instead of running a handler, and closes it again', async () => {
      const menu = [entry('Link'), entry('Photo')];
      const user = userEvent.setup();
      renderTabBar({ menu });

      await user.press(addButton());
      expect(menuReadsOpen()).toBe(true);
      expect(menu[0]?.onPress).not.toHaveBeenCalled();
      expect(
        screen.queryByRole('button', { name: t('labels.pantry') }),
      ).toBeNull();

      await user.press(addButton());
      expect(menuReadsOpen()).toBe(false);
      expect(
        screen.getByRole('button', { name: t('labels.pantry') }),
      ).toBeOnTheScreen();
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

    it('is dimmed and says why while nothing can be added, opening no menu', async () => {
      const refused = (key: string) => ({
        ...entry(key),
        disabledReason: 'Needs a connection',
      });
      const link = refused('Link');
      renderTabBar({ menu: [link, refused('Photo')] });
      expect(addButton()).toBeDisabled();

      await userEvent.setup().press(addButton());

      expect(toastService.info).toHaveBeenCalledWith('Needs a connection');
      expect(menuReadsOpen()).toBe(false);
      expect(link.onPress).not.toHaveBeenCalled();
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

  it('keeps the place in a tab switched back to', async () => {
    const user = userEvent.setup();
    renderTabBar();
    openDetail('Recipe');
    await user.press(screen.getByTestId(kitTestIDs.tab('Pantry')));

    await user.press(screen.getByTestId(kitTestIDs.tab('Recipe')));

    expect(screen.getByText('Recipe detail screen')).toBeVisible();
  });

  it('takes the focused tab back to its main screen when tapped again', async () => {
    const user = userEvent.setup();
    renderTabBar();
    openDetail('Recipe');

    await user.press(screen.getByTestId(kitTestIDs.tab('Recipe')));

    expect(screen.getByText('Recipe screen')).toBeVisible();
    expect(screen.queryByText('Recipe detail screen')).toBeNull();
  });

  it('does not navigate when the tabPress event is prevented', async () => {
    const user = userEvent.setup();
    renderTabBar({ pressPrevented: true });

    await user.press(screen.getByTestId(kitTestIDs.tab('ShoppingList')));

    // Stays on the original screen; the prevented event blocks navigation.
    expect(screen.getByText('Pantry screen')).toBeVisible();
    expect(screen.queryByText('ShoppingList screen')).toBeNull();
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
    await user.press(screen.getByTestId(kitTestIDs.tab('Profile')));

    // Profile is focused and not in the mainScreen map: it stays.
    expect(screen.getByTestId('active-tab')).toHaveTextContent('Profile');
    expect(screen.getByText('Profile screen')).toBeVisible();
  });

  describe('height', () => {
    afterEach(() => {
      setNavigationLabelsShown(true);
    });

    it('shows the tab labels, and hides them when asked', () => {
      renderTabBar();
      const pantryTab = () =>
        within(screen.getByTestId(kitTestIDs.tab('Pantry')));
      expect(pantryTab().getByText(t('labels.pantry'))).toBeTruthy();

      act(() => {
        setNavigationLabelsShown(false);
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
        // The hidden label is measured at half its size.
        fireEvent(fullWidth, 'layout', {
          nativeEvent: { layout: { width: width / 2 } },
        });
      });

      expect(typeof fullSize).toBe('number');
      const sizes = labels.map((_, index) => fontSizeOf(index));
      expect(new Set(sizes).size).toBe(1);
      // Android rounds a text size up to a whole pixel, and it still fits.
      const pixels = PixelRatio.get();
      const drawn = Math.ceil(Number(sizes[0]) * pixels);
      expect((120 * drawn) / (Number(fullSize) * pixels)).toBeLessThanOrEqual(
        60,
      );
      expect(sizes[0]).toBeGreaterThan(Number(fullSize) * 0.45);
    });

    it('keeps its height when labels are hidden, and the add button stays put', () => {
      renderTabBar();
      expect(barHeight()).toBe(TAB_BAR_HEIGHT);
      const labelledBottom = addButtonBottom();

      act(() => {
        setNavigationLabelsShown(false);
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

    it('keeps enlarged labels small enough for a short window', () => {
      mockWindow.fontScale = 2;
      withWindow(915, 411);
      renderTabBar();
      const shown = DEFAULT_ROUTES.map(route => {
        const [label, whole] = within(screen.getByTestId(kitTestIDs.tab(route)))
          .getAllByText(/./, { includeHiddenElements: true })
          .filter(text => text.props.numberOfLines === 1);
        if (!label || !whole) throw new Error(`no ${route} labels`);
        fireEvent(label, 'layout', { nativeEvent: { layout: { width: 90 } } });
        fireEvent(whole, 'layout', { nativeEvent: { layout: { width: 20 } } });
        return label;
      });

      for (const label of shown) {
        const { fontSize = 0 } = StyleSheet.flatten(label.props.style) ?? {};
        // The phone doubles it: at most 1.15 times the default 14.
        expect(fontSize * 2).toBeCloseTo(14 * 1.15);
      }
      mockWindow.fontScale = 1;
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
