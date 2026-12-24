import { Platform } from 'react-native';
import { act, screen } from '@testing-library/react-native';
import notifee from 'react-native-notify-kit';
import {
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import {
  registerFcmBackgroundHandler,
  registerFcmTapHandlers,
} from '../nativePushMessaging';
import {
  getMessaging,
  setBackgroundMessageHandler,
  onNotificationOpenedApp,
  getInitialNotification,
} from '@react-native-firebase/messaging';
import { t, translateIn } from '#i18n';

const tNotifications = translateIn('notifications');

const mockSetBackgroundHandler = setBackgroundMessageHandler as jest.Mock;
const mockOnNotificationOpenedApp = onNotificationOpenedApp as jest.Mock;
const mockGetInitialNotification = getInitialNotification as jest.Mock;
/** What the tray was asked to draw, one entry a notification. */
const drawn = () =>
  jest.mocked(notifee.displayNotification).mock.calls.map(([shown]) => shown);

/** Where the app was when the tap arrived, by the title Android's bar shows. */
const stayedPut = () => screen.getByRole('heading', { name: 'Profile' });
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

const setPlatform = (os: 'android' | 'ios') => {
  Object.defineProperty(Platform, 'OS', { value: os, writable: true });
};

describe('nativePushMessaging', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setPlatform('android');
    (getMessaging as jest.Mock).mockReturnValue({});
    mockGetInitialNotification.mockResolvedValue(null);
  });

  describe('registerFcmBackgroundHandler', () => {
    it('does nothing on iOS', () => {
      setPlatform('ios');
      registerFcmBackgroundHandler();
      expect(mockSetBackgroundHandler).not.toHaveBeenCalled();
    });

    it('registers a background handler on Android', () => {
      registerFcmBackgroundHandler();
      expect(mockSetBackgroundHandler).toHaveBeenCalledTimes(1);
    });

    it('draws a known type in local copy built from the payload names', async () => {
      registerFcmBackgroundHandler();
      const handler = mockSetBackgroundHandler.mock.calls[0][1];

      const data = {
        type: 'EXPIRY_REMINDER',
        title: 'Expiration Reminder',
        // Deliberately worded unlike the local copy, so the assertion below
        // distinguishes the two rather than matching a coincidence.
        body: 'Milk expires on 2026-09-19 UTC',
        itemName: 'Milk',
        // FCM stringifies every value; the copy builder reads a number.
        daysUntilExpiry: '3',
        notificationId: 'n1',
        category: 'PANTRY',
      };
      await handler({ messageId: 'm1', data });

      // The server's English is carried for the fallback path, never drawn.
      expect(drawn()).toEqual([
        expect.objectContaining({
          id: 'n1',
          title: tNotifications('notifications.copy.title.EXPIRY_REMINDER'),
          body: 'Milk: Expires in 3 days',
          data,
        }),
      ]);
    });

    it("falls back to the push's English for a type this build cannot word", async () => {
      registerFcmBackgroundHandler();
      const handler = mockSetBackgroundHandler.mock.calls[0][1];

      await handler({
        messageId: 'm1b',
        data: {
          type: 'QUARTERLY_DIGEST',
          title: 'Your quarter in food',
          body: 'You cooked 42 meals',
          notificationId: 'n1b',
        },
      });

      expect(drawn()).toEqual([
        expect.objectContaining({
          title: 'Your quarter in food',
          body: 'You cooked 42 meals',
        }),
      ]);
    });

    it('falls back to generic copy when a name the sentence needs was dropped', async () => {
      registerFcmBackgroundHandler();
      const handler = mockSetBackgroundHandler.mock.calls[0][1];

      // The size budget drops trailing fields; `itemName` did not survive.
      await handler({
        messageId: 'm1c',
        data: {
          type: 'EXPIRY_REMINDER',
          title: 'Expiration Reminder',
          body: 'Milk expires in 3 days',
          notificationId: 'n1c',
        },
      });

      const [shown] = drawn();
      expect(shown?.body).toBe(
        tNotifications('notifications.copy.message.expiryGeneric'),
      );
      expect(shown?.body).not.toContain('{{');
    });

    it("states a summary push's count in the reader's own plural form", async () => {
      registerFcmBackgroundHandler();
      const handler = mockSetBackgroundHandler.mock.calls[0][1];

      // A summary names only the set: no id, type, source or display parameters.
      await handler({
        messageId: 'm1d',
        data: {
          title: '3 new notifications',
          body: 'Milk expires in 2 days; Bread is running low; and 1 more',
          coalescedCount: '3',
          coalescedTypes: '["EXPIRY_REMINDER","LOW_STOCK"]',
        },
      });

      expect(drawn()).toEqual([
        expect.objectContaining({
          id: 'm1d',
          title: t('pushNotification.title'),
          body: t('pushNotification.coalesced', { count: 3 }),
        }),
      ]);
    });

    it('shows an authored announcement as its author wrote it', async () => {
      registerFcmBackgroundHandler();
      const handler = mockSetBackgroundHandler.mock.calls[0][1];

      await handler({
        messageId: 'm1e',
        data: {
          type: 'NEW_ITEM_ADDED',
          title: 'Scheduled maintenance',
          body: 'The app is read-only on Sunday.',
          isAuthoredContent: 'true',
          notificationId: 'n1e',
        },
      });

      expect(drawn()).toEqual([
        expect.objectContaining({
          title: 'Scheduled maintenance',
          body: 'The app is read-only on Sunday.',
        }),
      ]);
    });

    it('falls back to messageId when data has no notificationId', async () => {
      registerFcmBackgroundHandler();
      const handler = mockSetBackgroundHandler.mock.calls[0][1];

      await handler({ messageId: 'm2', data: { title: 'Hi', body: 'there' } });

      expect(drawn()).toEqual([expect.objectContaining({ id: 'm2' })]);
    });

    it('skips a message that carries a notification block (OS shows it)', async () => {
      registerFcmBackgroundHandler();
      const handler = mockSetBackgroundHandler.mock.calls[0][1];

      await handler({
        messageId: 'm3',
        notification: { title: 'Auto', body: 'displayed' },
        data: { title: 'Auto', body: 'displayed' },
      });

      expect(drawn()).toEqual([]);
    });

    it('skips a data message with neither title nor body', async () => {
      registerFcmBackgroundHandler();
      const handler = mockSetBackgroundHandler.mock.calls[0][1];

      await handler({ messageId: 'm4', data: { category: 'SYSTEM' } });

      expect(drawn()).toEqual([]);
    });
  });

  describe('registerFcmTapHandlers', () => {
    beforeEach(() => {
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
        registerFcmTapHandlers();
      });

    it('does nothing on iOS', () => {
      setPlatform('ios');
      const unsub = registerFcmTapHandlers();
      expect(mockOnNotificationOpenedApp).not.toHaveBeenCalled();
      expect(typeof unsub).toBe('function');
    });

    it('opens where a tap on Android leads while the app is in the background', async () => {
      await registered();
      const listener = mockOnNotificationOpenedApp.mock.calls[0][1];

      act(() => {
        listener({ data: { category: 'SHOPPING' } });
      });

      expect(tabShown('ShoppingList')).toBeVisible();
    });

    it('opens where the tap that launched the app leads, from getInitialNotification', async () => {
      mockGetInitialNotification.mockResolvedValue({
        data: { category: 'PANTRY' },
      });

      await registered();

      expect(tabShown('Pantry')).toBeVisible();
    });

    it('stays put when no notification launched the app', async () => {
      await registered();

      expect(mockGetInitialNotification).toHaveBeenCalledTimes(1);
      expect(stayedPut()).toBeVisible();
    });
  });
});
