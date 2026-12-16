import React from 'react';
import { Linking } from 'react-native';
import { CommonActions } from '@react-navigation/native';
import { act, screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { User } from '#store/slices/authSlice';
import type {
  NavigationState,
  PostLoginCredentials,
} from '#store/slices/appSlice';
import { useStore } from '#store';
import { Telemetry } from '#services/telemetry';
import NavigationService, { navigationRef } from '#services/NavigationService';
import { NativePerformanceService } from '#services/performance/NativePerformanceService';

// Mock all screen components
jest.mock('#screens/SplashScreen', () => ({
  SplashScreen: () => {
    const ReactMock = require('react');
    const { View, Text } = require('react-native');
    return ReactMock.createElement(
      View,
      { testID: 'splash-screen' },
      ReactMock.createElement(Text, null, 'Splash'),
    );
  },
}));
jest.mock('#screens/NotFoundScreen', () => ({
  NotFoundScreen: () => {
    const ReactMock = require('react');
    const { Text } = require('react-native');
    return ReactMock.createElement(Text, null, 'Not found');
  },
}));

// Mock all navigation stacks
jest.mock('../stacks/AuthStack', () => ({ AuthStack: () => null }));
jest.mock('../stacks/OnboardingStack', () => ({ OnboardingStack: () => null }));
jest.mock('../stacks/HomeTabs', () => ({ HomeTabs: () => null }));
jest.mock('../stacks/BarcodeStack', () => ({ BarcodeStack: () => null }));
jest.mock('../stacks/NotificationStack', () => ({
  NotificationStack: () => null,
}));

import { Navigation } from '../RootNavigator';

/** The store as this launch finds it. */
function given({
  isHydrated = true,
  user = null,
  navigationState = 'loading',
  postLoginCredentials = null,
  verificationSkipped = false,
}: {
  isHydrated?: boolean;
  user?: User | null;
  navigationState?: NavigationState;
  postLoginCredentials?: PostLoginCredentials | null;
  verificationSkipped?: boolean;
} = {}) {
  useStore.setState({
    isHydrated,
    user,
    navigationState,
    postLoginCredentials,
    userNavigationStates: user ? { [user.id]: { verificationSkipped } } : {},
  });
}

const account = (isEmailVerified: boolean, isOnboarded: boolean): User => ({
  id: '1',
  email: 'test@example.com',
  isEmailVerified,
  isOnboarded,
});

const routedTo = () => useStore.getState().navigationState;

/** The app's navigation opens from no link, and settles on its first route. */
async function launch() {
  const handedOver = Promise.resolve(null);
  jest.mocked(Linking.getInitialURL).mockReturnValue(handedOver);
  renderOnDevice(<Navigation />, { ownNavigation: true });
  await act(() => handedOver);
}

const LAUNCHES: Array<[string, User | null, boolean, NavigationState]> = [
  ['no one signed in', null, false, 'auth'],
  ['an unverified account', account(false, false), false, 'verification'],
  ['a skipped verification', account(false, true), true, 'main_app'],
  [
    'a skipped verification not onboarded',
    account(false, false),
    true,
    'onboarding',
  ],
  [
    'a verified account not onboarded',
    account(true, false),
    false,
    'onboarding',
  ],
  ['a fully set-up account', account(true, true), false, 'main_app'],
];

describe('Navigation (RootNavigator)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('shows the splash before the store hydrates, and decides nothing', async () => {
    given({ isHydrated: false, navigationState: 'main_app' });

    await launch();

    expect(screen.getByTestId('splash-screen')).toBeTruthy();
    expect(routedTo()).toBe('main_app');
  });

  it('opens the navigation, and replays what was asked before it', async () => {
    given({ navigationState: 'auth' });
    NavigationService.navigate('NotFound');

    await launch();

    expect(screen.getByText('Not found')).toBeVisible();
  });

  it.each(LAUNCHES)(
    'routes a launch with %s',
    async (_, user, verificationSkipped, target) => {
      given({ user, verificationSkipped, navigationState: 'auth' });

      await launch();

      expect(routedTo()).toBe(target);
    },
  );

  describe('a sign-in that holds a gate', () => {
    it('stays on biometric setup when the account reaches the app', async () => {
      given({ navigationState: 'auth' });
      await launch();

      act(() => {
        useStore.setState({
          navigationState: 'biometric_setup',
          postLoginCredentials: {
            email: 'test@example.com',
            offer: 'biometrics',
          },
          user: account(true, true),
        });
      });

      expect(routedTo()).toBe('biometric_setup');
    });

    it('stays while a post-sign-in step is pending, before its stage commits', async () => {
      given({ navigationState: 'auth' });
      await launch();

      act(() => {
        useStore.setState({
          postLoginCredentials: {
            email: 'test@example.com',
            offer: 'biometrics',
          },
          user: account(true, true),
        });
      });

      expect(routedTo()).toBe('auth');
    });
  });

  it('reports each screen once, however often the state changes', async () => {
    given({ navigationState: 'auth' });
    await launch();
    const changeParams = () => {
      act(() => {
        navigationRef.dispatch(CommonActions.setParams({ at: Math.random() }));
      });
    };

    changeParams();
    act(() => {
      NavigationService.navigate('NotFound');
    });
    changeParams();
    changeParams();

    expect(jest.mocked(Telemetry.trackScreen).mock.calls).toEqual([
      ['Auth'],
      ['NotFound'],
    ]);
  });

  describe('the app_fully_drawn_ms interactive gate', () => {
    const gate = () =>
      jest.spyOn(NativePerformanceService, 'noteInteractiveGate');

    // `navigationState` is persisted: a launch straight into the app after a
    // session that ended on sign-in has no human wait to exclude.
    it('does not suppress the metric when only the PERSISTED state was a gate', async () => {
      const noted = gate();
      given({ navigationState: 'auth', user: account(true, true) });

      await launch();

      expect(routedTo()).toBe('main_app');
      expect(noted).not.toHaveBeenCalled();
    });

    it('suppresses the metric when THIS launch resolves to a gate', async () => {
      const noted = gate();
      given({ navigationState: 'main_app' });

      await launch();

      expect(routedTo()).toBe('auth');
      expect(noted).toHaveBeenCalledTimes(1);
    });

    it('suppresses on a verification gate too, not just sign-in', async () => {
      const noted = gate();
      given({ user: account(false, false) });

      await launch();

      expect(routedTo()).toBe('verification');
      expect(noted).toHaveBeenCalledTimes(1);
    });
  });
});
