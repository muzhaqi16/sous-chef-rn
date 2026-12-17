import { Platform } from 'react-native';
import { act, screen } from '@testing-library/react-native';
import {
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { useNotificationStore } from '#features/notifications/store/notificationStore';
import { registerIosPushTapHandlers } from '../iosPushMessaging';

const mockAddEventListener = jest.fn();
const mockRemoveEventListener = jest.fn();
const mockGetInitialNotification = jest.fn();

jest.mock('@react-native-community/push-notification-ios', () => ({
  __esModule: true,
  default: {
    addEventListener: (...args: unknown[]) => mockAddEventListener(...args),
    removeEventListener: (...args: unknown[]) =>
      mockRemoveEventListener(...args),
    getInitialNotification: (...args: unknown[]) =>
      mockGetInitialNotification(...args),
    FetchResult: {
      NewData: 'UIBackgroundFetchResultNewData',
      NoData: 'UIBackgroundFetchResultNoData',
      ResultFailed: 'UIBackgroundFetchResultFailed',
    },
  },
}));

/** Where the app was when the tap arrived. */
const stayedPut = () => screen.getByText(standInText('Profile'));
const tabs = {
  Pantry: standInText('Home', {
    screen: 'Pantry',
    params: { screen: 'PantryMain' },
  }),
  ShoppingList: standInText('Home', {
    screen: 'ShoppingList',
    params: { screen: 'ShoppingListMain' },
  }),
};
/** The tab's main screen, under the tabs. */
const tabShown = (tab: keyof typeof tabs) => screen.getByText(tabs[tab]);
const detailShown = (id: string) =>
  screen.getByText(
    standInText('Notifications', {
      screen: 'NotificationDetail',
      params: { id },
    }),
  );

const setPlatform = (os: 'android' | 'ios') => {
  Object.defineProperty(Platform, 'OS', { value: os, writable: true });
};

/** A PushNotification stub whose getData() returns the given userInfo. */
const notif = (data: Record<string, unknown>) => ({ getData: () => data });

const getTapHandler = (): ((n: { getData: () => unknown }) => void) => {
  const call = mockAddEventListener.mock.calls.find(
    c => c[0] === 'localNotification',
  );
  return call?.[1];
};

const getBackgroundHandler = (): ((n: {
  finish: (result: string) => void;
}) => void) => {
  const call = mockAddEventListener.mock.calls.find(
    c => c[0] === 'notification',
  );
  return call?.[1];
};

describe('registerIosPushTapHandlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setPlatform('ios');
    mockGetInitialNotification.mockResolvedValue(null);
    useNotificationStore.getState().noteOpenedFromPush(null);
    // The app is open on some screen when the tap arrives.
    renderScreenOnDevice(
      standIn,
      { name: 'Profile' },
      { screens: { Home: standIn, Notifications: standIn } },
    );
  });

  /** Registers the handlers and lets the launching tap's lookup settle. */
  const registered = () =>
    act(async () => {
      registerIosPushTapHandlers();
    });

  it('does nothing on Android', () => {
    setPlatform('android');
    const unsubscribe = registerIosPushTapHandlers();
    expect(mockAddEventListener).not.toHaveBeenCalled();
    expect(mockGetInitialNotification).not.toHaveBeenCalled();
    expect(unsubscribe).toBeInstanceOf(Function);
  });

  it('opens where a background tap leads, by the notification userInfo', async () => {
    await registered();
    act(() => {
      getTapHandler()(notif({ category: 'PANTRY', notificationId: 'n1' }));
    });
    expect(tabShown('Pantry')).toBeVisible();
    expect(useNotificationStore.getState().openedFromPush).toBe('n1');
  });

  it('opens where the tap that launched the app leads, from getInitialNotification', async () => {
    mockGetInitialNotification.mockResolvedValue(
      notif({ category: 'SHOPPING' }),
    );
    await registered();
    expect(tabShown('ShoppingList')).toBeVisible();
  });

  it('stays put when no notification launched the app', async () => {
    await registered();
    expect(mockGetInitialNotification).toHaveBeenCalledTimes(1);
    expect(stayedPut()).toBeVisible();
  });

  describe('InitialNotificationTap native cache', () => {
    const { NativeModules } = jest.requireActual('react-native');

    afterEach(() => {
      delete NativeModules.InitialNotificationTap;
    });

    it('opens where the natively cached launching tap leads and skips the fallback', async () => {
      const consume = jest
        .fn()
        .mockResolvedValue({ category: 'MEAL_PLAN', notificationId: 'n7' });
      NativeModules.InitialNotificationTap = { consume };

      await registered();

      expect(consume).toHaveBeenCalledTimes(1);
      expect(detailShown('n7')).toBeVisible();
      expect(mockGetInitialNotification).not.toHaveBeenCalled();
    });

    it('stays put and does not fall back when the cache is empty', async () => {
      const consume = jest.fn().mockResolvedValue(null);
      NativeModules.InitialNotificationTap = { consume };

      await registered();

      expect(consume).toHaveBeenCalledTimes(1);
      expect(stayedPut()).toBeVisible();
      expect(mockGetInitialNotification).not.toHaveBeenCalled();
    });
  });

  it('completes a silent/background notification by calling finish()', async () => {
    await registered();
    const finish = jest.fn();
    act(() => {
      getBackgroundHandler()({ finish });
    });
    expect(finish).toHaveBeenCalledWith('UIBackgroundFetchResultNoData');
    // Background pushes are not routed like taps.
    expect(stayedPut()).toBeVisible();
  });

  it('unsubscribes both the localNotification and notification listeners', async () => {
    let unsubscribe = () => {};
    await act(async () => {
      unsubscribe = registerIosPushTapHandlers();
    });
    unsubscribe();
    expect(mockRemoveEventListener).toHaveBeenCalledWith('localNotification');
    expect(mockRemoveEventListener).toHaveBeenCalledWith('notification');
  });
});
