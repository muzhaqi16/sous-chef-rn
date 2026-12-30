import React from 'react';
import { Linking } from 'react-native';
import { CommonActions } from '@react-navigation/native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { inLanguage } from '#/test-utils/inLanguage';
import type { User } from '#store/slices/authSlice';
import type {
  NavigationState,
  PostLoginCredentials,
} from '#store/slices/appSlice';
import { useStore } from '#store';
import { Telemetry } from '#services/telemetry';
import NavigationService, { navigationRef } from '#services/NavigationService';
import { NativePerformanceService } from '#services/performance/NativePerformanceService';
import { kitTestIDs } from '#components/testIDs';
import { t, translateIn } from '#i18n';
import { overrideBuildFlags } from '#hooks/settings/useFeatureFlag';
import { Navigation } from '../RootNavigator';

/** The store as this launch finds it. */
function given({
  isHydrated = true,
  user = null,
  deviceProfile = null,
  navigationState = 'loading',
  postLoginCredentials = null,
  verificationSkipped = false,
}: {
  isHydrated?: boolean;
  user?: User | null;
  deviceProfile?: User | null;
  navigationState?: NavigationState;
  postLoginCredentials?: PostLoginCredentials | null;
  verificationSkipped?: boolean;
} = {}) {
  useStore.setState({
    isHydrated,
    user,
    deviceProfile,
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

const withoutAccount = (isOnboarded: boolean): User => ({
  id: 'device-1',
  email: null,
  isEmailVerified: null,
  isOnboarded,
});

const routedTo = () => useStore.getState().navigationState;

/** The app's navigation opens from no link, and settles on its first route. */
async function launch(...seed: Seed[]) {
  const handedOver = Promise.resolve(null);
  jest.mocked(Linking.getInitialURL).mockReturnValue(handedOver);
  renderOnDevice(<Navigation />, { ownNavigation: true, seed });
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

    expect(screen.getByTestId(kitTestIDs.splashScreen)).toBeVisible();
    expect(routedTo()).toBe('main_app');
  });

  it('opens the navigation, and replays what was asked before it', async () => {
    given({ navigationState: 'auth' });
    NavigationService.navigate('NotFound');

    await launch();

    expect(screen.getByText(t('notFound.message'))).toBeVisible();
  });

  it.each(LAUNCHES)(
    'routes a launch with %s',
    async (_, user, verificationSkipped, target) => {
      given({ user, verificationSkipped, navigationState: 'auth' });

      await launch();

      expect(routedTo()).toBe(target);
    },
  );

  describe('a person with no account', () => {
    afterEach(() => overrideBuildFlags());

    it.each<[string, boolean, NavigationState]>([
      ['onboarding when it never finished', false, 'onboarding'],
      ['the app once set up', true, 'main_app'],
    ])('launches into %s', async (_, isOnboarded, target) => {
      given({ deviceProfile: withoutAccount(isOnboarded) });

      await launch();

      expect(routedTo()).toBe(target);
    });

    it('launches into the app after closing it on sign-in, the feature off or on', async () => {
      overrideBuildFlags({ useWithoutAccount: false });
      given({ deviceProfile: withoutAccount(true), navigationState: 'auth' });

      await launch();

      expect(routedTo()).toBe('main_app');
    });

    it('stays on a sign-in opened over the app until the account is in', async () => {
      given({ deviceProfile: withoutAccount(true) });
      await launch();

      act(() => useStore.getState().setNavigationState('auth'));
      expect(routedTo()).toBe('auth');

      act(() => {
        useStore.setState({ user: account(true, true), deviceProfile: null });
      });
      expect(routedTo()).toBe('main_app');
    });
  });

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
    await inLanguage('es', () => {
      act(() => navigationRef.goBack());
    });

    expect(jest.mocked(Telemetry.trackScreen).mock.calls).toEqual([
      ['LandingAuth'],
      ['NotFound'],
      ['LandingAuth'],
    ]);
  });

  const recipeName = () =>
    screen.getByPlaceholderText(
      translateIn('recipes')('recipes.namePlaceholder'),
    );

  /** The app open on a pantry item added on October 24. */
  const launchOnMilk = async () => {
    given({ user: account(true, true) });
    await launch(
      anAccount({ id: '1' }),
      aPantry({
        id: 'pantry-1',
        selected: true,
        items: [
          aPantryItem({
            id: 'milk',
            name: 'Milk',
            createdAt: '2026-10-24T12:00:00.000Z',
            tags: [],
            photos: [],
            nutrition: null,
          }),
        ],
      }),
    );
    act(() => {
      NavigationService.navigate('PantryItemDetail', { itemId: 'milk' });
    });
  };

  it('keeps the person where they are when the language changes, its dates in the new one', async () => {
    const heard = jest.fn();
    const stopHearing = navigationRef.addListener('state', heard);
    await launchOnMilk();
    expect(screen.getByText('Oct 24, 2026')).toBeVisible();

    await inLanguage('es', () => {
      expect(screen.getByText('24 oct 2026')).toBeVisible();

      heard.mockClear();
      act(() => navigationRef.goBack());
      expect(screen.queryByText('24 oct 2026')).toBeNull();
      expect(screen.getByLabelText('Hoy')).toBeVisible();
      // What was listening before the app's screens started hears them still.
      expect(heard).toHaveBeenCalled();
    });
    stopHearing();
  });

  it('keeps what is typed in a form when the language changes, the dates behind it new once it is dropped', async () => {
    await launchOnMilk();
    act(() => {
      NavigationService.navigate('RecipeCreate');
    });
    const typed = 'Oat pancakes';
    fireEvent.changeText(recipeName(), typed);

    await inLanguage('es', () => {
      expect(recipeName()).toHaveDisplayValue(typed);

      fireEvent.changeText(recipeName(), '');
      act(() => navigationRef.goBack());
      expect(screen.getByText('24 oct 2026')).toBeVisible();
    });
  });

  describe('the app_fully_drawn_ms interactive gate', () => {
    const start = globalThis as { __APP_START_TIMESTAMP?: number };

    beforeEach(() => {
      NativePerformanceService.resetStartupLatchesForTesting();
      start.__APP_START_TIMESTAMP = Date.now();
    });

    afterAll(() => {
      NativePerformanceService.resetStartupLatchesForTesting();
      delete start.__APP_START_TIMESTAMP;
    });

    /** The launch's content has painted: whether the metric was reported. */
    const fullyDrawnReported = () => {
      NativePerformanceService.markFullyDrawn();
      return jest
        .mocked(Telemetry.histogram)
        .mock.calls.some(([name]) => name === 'app_fully_drawn_ms');
    };

    // `navigationState` is persisted: a launch straight into the app after a
    // session that ended on sign-in has no human wait to exclude.
    it('does not suppress the metric when only the PERSISTED state was a gate', async () => {
      given({ navigationState: 'auth', user: account(true, true) });

      await launch();

      expect(routedTo()).toBe('main_app');
      expect(fullyDrawnReported()).toBe(true);
    });

    it('suppresses the metric when THIS launch resolves to a gate', async () => {
      given({ navigationState: 'main_app' });

      await launch();

      expect(routedTo()).toBe('auth');
      expect(fullyDrawnReported()).toBe(false);
    });

    it('suppresses on a verification gate too, not just sign-in', async () => {
      given({ user: account(false, false) });

      await launch();

      expect(routedTo()).toBe('verification');
      expect(fullyDrawnReported()).toBe(false);
    });
  });
});
