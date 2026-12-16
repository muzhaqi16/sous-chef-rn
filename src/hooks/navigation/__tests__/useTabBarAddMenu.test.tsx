import React, { createContext, useContext, type ReactNode } from 'react';
import { CommonActions } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { navigationRef } from '#services/NavigationService';
import { toastService } from '#services/toastService';
import type { TabBarAddAction } from '#context/TabBarActionsContext';
import { useStore } from '#store';
import { useTabBarAddMenu } from '../useTabBarAddMenu';

const mockSetAddMenu = jest.fn();
const mockSetAddMenuOpen = jest.fn();

jest.mock('#context/TabBarActionsContext', () => ({
  useTabBarSetters: () => ({
    setAddMenu: mockSetAddMenu,
    setAddMenuOpen: mockSetAddMenuOpen,
  }),
}));

const HostContext = createContext<ReactNode>(null);
const Host = () => useContext(HostContext);
const Elsewhere = () => null;

// RecipeMain's stack sits inside a tab navigator, on the Recipe tab, as the
// app's tabs hold it.
const Tabs = createBottomTabNavigator({
  initialRouteName: 'Recipe',
  tabBar: () => null,
  screenOptions: { headerShown: false },
  screens: {
    Pantry: Elsewhere,
    Recipe: createNativeStackNavigator({
      screenOptions: { headerShown: false },
      screens: { RecipeMain: Host },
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

/** The hook on the Recipe tab's main screen, the tab on screen. */
const onRecipeTab = <T, P>(hook: (props: P) => T, initialProps?: P) =>
  renderHookOnDevice(hook, { within: InRecipeTab, initialProps });

/** The person switches to another tab. */
const leaveTab = () => {
  act(() => {
    navigationRef.dispatch(CommonActions.navigate('Pantry'));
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

/** The actions of the latest registration for a tab. */
const registeredFor = (tab: string): readonly TabBarAddAction[] => {
  const call = mockSetAddMenu.mock.calls.filter(([t]) => t === tab).at(-1);
  return (call?.[1] ?? []) as readonly TabBarAddAction[];
};

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  useStore.setState({ pendingTabAdd: null });
});

describe('useTabBarAddMenu', () => {
  it('registers the menu under the tab holding the focused screen', () => {
    onRecipeTab(() => useTabBarAddMenu([action('link'), action('manual')]));

    expect(registeredFor('Recipe').map(a => a.key)).toEqual(['link', 'manual']);
  });

  it('closes the menu on blur and keeps it registered', () => {
    const actions = [action('link'), action('manual')];
    onRecipeTab(() => useTabBarAddMenu(actions));
    mockSetAddMenu.mockClear();

    leaveTab();

    expect(mockSetAddMenuOpen).toHaveBeenCalledWith(false);
    expect(mockSetAddMenu).not.toHaveBeenCalled();
  });

  it('removes the menu when the screen unmounts', () => {
    const { unmount } = onRecipeTab(() =>
      useTabBarAddMenu([action('link'), action('manual')]),
    );

    unmount();

    expect(mockSetAddMenu).toHaveBeenLastCalledWith('Recipe', undefined);
  });

  it('hands the bar the latest handler', () => {
    const first = jest.fn();
    const latest = jest.fn();
    const { rerender } = onRecipeTab(
      ({ onPress }: { onPress: () => void }) =>
        useTabBarAddMenu([action('link', { onPress }), action('manual')]),
      { onPress: first },
    );

    rerender({ onPress: latest });
    registeredFor('Recipe')[0]?.onPress();

    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('registers again when what an entry shows changes', () => {
    const { rerender } = onRecipeTab(
      ({ reason }: { reason?: string }) =>
        useTabBarAddMenu([
          action('link', { disabledReason: reason }),
          action('manual'),
        ]),
      { reason: undefined as string | undefined },
    );

    rerender({ reason: 'Needs a connection' });

    expect(registeredFor('Recipe')[0]?.disabledReason).toBe(
      'Needs a connection',
    );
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
      onRecipeTab(() => useTabBarAddMenu([link, manual]));

      expect(manual.onPress).toHaveBeenCalledTimes(1);
      expect(link.onPress).not.toHaveBeenCalled();
      expect(useStore.getState().pendingTabAdd).toBeNull();
    });

    it('runs the only action when it names none', () => {
      const only = action('add');
      handOver();
      onRecipeTab(() => useTabBarAddMenu([only]));

      expect(only.onPress).toHaveBeenCalledTimes(1);
    });

    it('opens the menu when it names none and there are several', () => {
      const link = action('link');
      handOver();
      onRecipeTab(() => useTabBarAddMenu([link, action('manual')]));

      expect(mockSetAddMenuOpen).toHaveBeenCalledWith(true);
      expect(link.onPress).not.toHaveBeenCalled();
    });

    // The menu shows the reason the add cannot run.
    it('opens the menu instead of running a disabled action', () => {
      const manual = action('manual', { disabledReason: 'Read-only list' });
      handOver('manual');
      onRecipeTab(() => useTabBarAddMenu([action('link'), manual]));

      expect(manual.onPress).not.toHaveBeenCalled();
      expect(mockSetAddMenuOpen).toHaveBeenCalledWith(true);
    });

    // The bar draws no menu for one action, so an open one would show nothing.
    it("says a lone disabled action's reason rather than opening a menu", () => {
      const meal = action('meal', {
        disabledReason: 'Create a meal plan first',
      });
      handOver('meal');
      onRecipeTab(() => useTabBarAddMenu([meal]));

      expect(meal.onPress).not.toHaveBeenCalled();
      expect(toastService.info).toHaveBeenCalledWith(
        'Create a meal plan first',
      );
      expect(mockSetAddMenuOpen).not.toHaveBeenCalledWith(true);
    });

    it('opens no menu for a tab with no actions', () => {
      handOver('meal');
      onRecipeTab(() => useTabBarAddMenu([]));

      expect(mockSetAddMenuOpen).not.toHaveBeenCalledWith(true);
      expect(useStore.getState().pendingTabAdd).toBeNull();
    });

    it("drops another tab's add without running anything", () => {
      const link = action('link');
      useStore.getState().setPendingTabAdd({ tab: 'Pantry' });
      onRecipeTab(() => useTabBarAddMenu([link]));

      expect(link.onPress).not.toHaveBeenCalled();
      expect(mockSetAddMenuOpen).not.toHaveBeenCalledWith(true);
      expect(useStore.getState().pendingTabAdd).toBeNull();
    });

    it('starts it once, however often the actions change after', () => {
      const onPress = jest.fn();
      handOver('add');
      const { rerender } = onRecipeTab(
        ({ label }: { label: string }) =>
          useTabBarAddMenu([action('add', { label, onPress })]),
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
          ({ ready }: { ready: boolean }) =>
            useTabBarAddMenu([
              action('search', { onPress, ...(!ready && loading) }),
              action('manual', ready ? {} : loading),
            ]),
          { ready: false },
        );
        expect(onPress).not.toHaveBeenCalled();
        expect(mockSetAddMenuOpen).not.toHaveBeenCalledWith(true);
        expect(toastService.info).not.toHaveBeenCalled();

        rerender({ ready: true });

        expect(onPress).toHaveBeenCalledTimes(1);
        expect(mockSetAddMenuOpen).not.toHaveBeenCalledWith(true);
        expect(useStore.getState().pendingTabAdd).toBeNull();
      });

      it('says why once loading ends in a refusal', () => {
        handOver('search');
        const { rerender } = onRecipeTab(
          ({ ready }: { ready: boolean }) =>
            useTabBarAddMenu([
              action(
                'search',
                ready ? { disabledReason: 'No permission' } : loading,
              ),
            ]),
          { ready: false },
        );

        rerender({ ready: true });

        expect(toastService.info).toHaveBeenCalledWith('No permission');
      });

      it('drops it when the tab loses focus first', () => {
        const onPress = jest.fn();
        handOver('search');
        const { rerender } = onRecipeTab(
          ({ ready }: { ready: boolean }) =>
            useTabBarAddMenu([
              action('search', { onPress, ...(!ready && loading) }),
            ]),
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
