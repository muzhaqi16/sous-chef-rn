import React, { createContext, useContext, type ReactNode } from 'react';
import { CommonActions, StackActions } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, screen, userEvent } from '@testing-library/react-native';
import { FloatingTabBar } from '#app/FloatingTabBar/FloatingTabBar';
import { addMenuEntries, pressAdd } from '#/test-utils/builders/homeTabs';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { navigationRef } from '#services/NavigationService';
import { toastService } from '#services/toastService';
import {
  TabBarActionsProvider,
  type TabBarAddAction,
} from '#context/TabBarActionsContext';
import { TAB_APPEARANCE } from '#features/registry';
import { useStore } from '#store';
import { useTabBarAddMenu } from '../useTabBarAddMenu';

const HostContext = createContext<ReactNode>(null);
const Host = () => useContext(HostContext);
const Elsewhere = () => null;

// RecipeMain's stack sits inside a tab navigator, on the Recipe tab, under the
// app's tab bar, as the app's tabs hold it.
const Tabs = createBottomTabNavigator({
  initialRouteName: 'Recipe',
  tabBar: props => <FloatingTabBar {...props} tabs={TAB_APPEARANCE} />,
  layout: ({ children }) => (
    <TabBarActionsProvider>{children}</TabBarActionsProvider>
  ),
  screenOptions: { headerShown: false },
  screens: {
    Pantry: Elsewhere,
    Recipe: createNativeStackNavigator({
      screenOptions: { headerShown: false },
      screens: { RecipeMain: Host, RecipeElsewhere: Elsewhere },
    }),
  },
}).getComponent();

function InRecipeTab({ children }: { children: ReactNode }) {
  return (
    <HostContext.Provider value={children}>
      <Tabs />
    </HostContext.Provider>
  );
}

/**
 * The hook as a screen calls it, with the menu `props` build. Compiled, so the
 * menu stays the same array until they change, as a screen's does.
 */
function useScreenMenu<P>(
  menu: (props: P) => readonly TabBarAddAction[],
  props: P,
) {
  useTabBarAddMenu(menu(props));
}

/** The hook on the Recipe tab's main screen, the tab on screen. */
const onRecipeTab = <P,>(
  menu: (props: P) => readonly TabBarAddAction[],
  initialProps?: P,
) =>
  renderHookOnDevice((props: P) => useScreenMenu(menu, props), {
    within: InRecipeTab,
    initialProps,
  });

/** The person opens another screen over the hook's, in the same tab. */
const openAbove = () => {
  act(() => {
    navigationRef.dispatch(StackActions.push('RecipeElsewhere'));
  });
};

/** The hook's screen leaves the tab's stack, another in its place. */
const replaceScreen = () => {
  act(() => {
    navigationRef.dispatch(StackActions.replace('RecipeElsewhere'));
  });
};

/** The person switches to another tab. */
const leaveTab = () => {
  act(() => {
    navigationRef.dispatch(CommonActions.navigate('Pantry'));
  });
};

/** The person comes back to the hook's tab. */
const openTab = () => {
  act(() => {
    navigationRef.dispatch(CommonActions.navigate('Recipe'));
  });
};

const action = (
  key: string,
  overrides: Partial<TabBarAddAction> = {},
): TabBarAddAction => ({
  key,
  label: key,
  icon: 'add',
  onPress: jest.fn(),
  ...overrides,
});

/** Whether the `+` menu is open on screen. */
const menuOpen = (): boolean => screen.queryAllByRole('menuitem').length > 0;

/** Taps the open menu's entry named `label`. */
const pressEntry = (label: string) =>
  userEvent.setup().press(screen.getByRole('menuitem', { name: label }));

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  useStore.setState({ pendingTabAdd: null });
});

describe('useTabBarAddMenu', () => {
  it('puts the menu on the `+` of the tab holding the focused screen', async () => {
    onRecipeTab(() => [action('link'), action('manual')]);

    await pressAdd();

    expect(addMenuEntries()).toEqual(['link', 'manual']);
  });

  it('closes the menu on blur and keeps it on the `+`', async () => {
    onRecipeTab(() => [action('link'), action('manual')]);
    await pressAdd();

    openAbove();

    expect(menuOpen()).toBe(false);
    await pressAdd();
    expect(addMenuEntries()).toEqual(['link', 'manual']);
  });

  it('takes the menu off the `+` when the screen unmounts', async () => {
    onRecipeTab(() => [action('link'), action('manual')]);

    replaceScreen();
    await pressAdd();

    expect(menuOpen()).toBe(false);
  });

  it('runs the latest handler from the menu', async () => {
    const first = jest.fn();
    const latest = jest.fn();
    const { rerender } = onRecipeTab(
      ({ onPress }: { onPress: () => void }) => [
        action('link', { onPress }),
        action('manual'),
      ],
      { onPress: first },
    );

    rerender({ onPress: latest });
    await pressAdd();
    await pressEntry('link');

    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('shows what an entry shows once it changes', async () => {
    const { rerender } = onRecipeTab(
      ({ reason }: { reason?: string }) => [
        action('link', { disabledReason: reason }),
        action('manual'),
      ],
      { reason: undefined as string | undefined },
    );

    rerender({ reason: 'Needs a connection' });
    await pressAdd();

    expect(addMenuEntries()).toEqual(['link, Needs a connection', 'manual']);
  });

  describe('an add another tab asked for', () => {
    const handOver = (actionKey?: string) =>
      useStore
        .getState()
        .setPendingTabAdd({ tab: 'Recipe', ...(actionKey && { actionKey }) });

    it('runs the action it names when the tab gains focus', () => {
      const link = action('link');
      const manual = action('manual');
      handOver('manual');
      onRecipeTab(() => [link, manual]);

      expect(manual.onPress).toHaveBeenCalledTimes(1);
      expect(link.onPress).not.toHaveBeenCalled();
      expect(useStore.getState().pendingTabAdd).toBeNull();
    });

    it('runs the only action when it names none', () => {
      const only = action('add');
      handOver();
      onRecipeTab(() => [only]);

      expect(only.onPress).toHaveBeenCalledTimes(1);
    });

    it('opens the menu when it names none and there are several', () => {
      const link = action('link');
      handOver();
      onRecipeTab(() => [link, action('manual')]);

      expect(addMenuEntries()).toEqual(['link', 'manual']);
      expect(link.onPress).not.toHaveBeenCalled();

      // Asked again from another tab, with this one's screen still mounted.
      leaveTab();
      expect(menuOpen()).toBe(false);
      handOver();
      openTab();
      expect(addMenuEntries()).toEqual(['link', 'manual']);
    });

    // The menu shows the reason the add cannot run.
    it('opens the menu instead of running a disabled action', () => {
      const manual = action('manual', { disabledReason: 'Read-only list' });
      handOver('manual');
      onRecipeTab(() => [action('link'), manual]);

      expect(manual.onPress).not.toHaveBeenCalled();
      expect(addMenuEntries()).toEqual(['link', 'manual, Read-only list']);
    });

    // The bar draws no menu for one action, so an open one would show nothing.
    it("says a lone disabled action's reason rather than opening a menu", () => {
      const meal = action('meal', {
        disabledReason: 'Create a meal plan first',
      });
      handOver('meal');
      onRecipeTab(() => [meal]);

      expect(meal.onPress).not.toHaveBeenCalled();
      expect(toastService.info).toHaveBeenCalledWith(
        'Create a meal plan first',
      );
      expect(menuOpen()).toBe(false);
    });

    it('opens no menu for a tab with no actions', () => {
      handOver('meal');
      onRecipeTab(() => []);

      expect(menuOpen()).toBe(false);
      expect(useStore.getState().pendingTabAdd).toBeNull();
    });

    it("drops another tab's add without running anything", () => {
      const link = action('link');
      useStore.getState().setPendingTabAdd({ tab: 'Pantry' });
      onRecipeTab(() => [link]);

      expect(link.onPress).not.toHaveBeenCalled();
      expect(menuOpen()).toBe(false);
      expect(useStore.getState().pendingTabAdd).toBeNull();
    });

    it('starts it once, however often the actions change after', () => {
      const onPress = jest.fn();
      handOver('add');
      const { rerender } = onRecipeTab(
        ({ label }: { label: string }) => [action('add', { label, onPress })],
        { label: 'Add' },
      );

      rerender({ label: 'Add item' });

      expect(onPress).toHaveBeenCalledTimes(1);
    });

    describe('naming an action still loading', () => {
      const loading = { disabledReason: 'Loading', pending: true };

      it('runs it once it can, with no menu in between', () => {
        const onPress = jest.fn();
        handOver('search');
        const { rerender } = onRecipeTab(
          ({ ready }: { ready: boolean }) => [
            action('search', { onPress, ...(!ready && loading) }),
            action('manual', ready ? {} : loading),
          ],
          { ready: false },
        );
        expect(onPress).not.toHaveBeenCalled();
        expect(menuOpen()).toBe(false);
        expect(toastService.info).not.toHaveBeenCalled();

        rerender({ ready: true });

        expect(onPress).toHaveBeenCalledTimes(1);
        expect(menuOpen()).toBe(false);
        expect(useStore.getState().pendingTabAdd).toBeNull();
      });

      it('says why once loading ends in a refusal', () => {
        handOver('search');
        const { rerender } = onRecipeTab(
          ({ ready }: { ready: boolean }) => [
            action(
              'search',
              ready ? { disabledReason: 'No permission' } : loading,
            ),
          ],
          { ready: false },
        );

        rerender({ ready: true });

        expect(toastService.info).toHaveBeenCalledWith('No permission');
      });

      it('drops it when the tab loses focus first', () => {
        const onPress = jest.fn();
        handOver('search');
        const { rerender } = onRecipeTab(
          ({ ready }: { ready: boolean }) => [
            action('search', { onPress, ...(!ready && loading) }),
          ],
          { ready: false },
        );
        leaveTab();

        rerender({ ready: true });

        expect(onPress).not.toHaveBeenCalled();
        expect(useStore.getState().pendingTabAdd).toBeNull();
      });
    });
  });
});
