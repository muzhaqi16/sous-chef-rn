import { Platform } from 'react-native';
import { act } from '@testing-library/react-native';
import {
  anAccount,
  type NotificationPreferencesSeed,
} from '#/test-utils/builders/account';
import { aNotification } from '#/test-utils/builders/notification';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { showLocalNotification } from '#services/notifications/localNotificationHelper';
import { useDrawArrivalsWhileAway } from '../useDrawArrivalsWhileAway';

jest.mock('#services/notifications/localNotificationHelper');

/** A low-stock alert a live pull brings. */
const lowStockArrives = () =>
  act(() => {
    seedDevice(aNotification({ id: 'n1', arrived: true }));
  });

const drawn = () =>
  jest.mocked(showLocalNotification).mock.calls.map(([shown]) => shown.title);

/** Push and low-stock alerts on, and no quiet hours, unless `choices` says. */
const drawingFor = (choices: NotificationPreferencesSeed = {}) =>
  renderHookOnDevice(() => useDrawArrivalsWhileAway(true), {
    seed: [
      anAccount({
        id: 'user-1',
        notifications: {
          isPushEnabled: true,
          isLowStockAlertsEnabled: true,
          isQuietHoursEnabled: false,
          ...choices,
        },
      }),
    ],
  });

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(Platform, 'OS', 'android');
  memoryLifecycle().moveTo('background');
});

afterEach(() => {
  memoryLifecycle().moveTo('active');
  jest.restoreAllMocks();
});

describe('a notification arriving while the app is away', () => {
  it('is drawn in the tray in the person’s words', () => {
    drawingFor();

    lowStockArrives();

    expect(drawn()).toEqual(['Low stock']);
  });

  it('is not drawn while the app is open', () => {
    memoryLifecycle().moveTo('active');
    drawingFor();

    lowStockArrives();

    expect(drawn()).toEqual([]);
  });

  it('is not drawn in quiet hours', () => {
    drawingFor({
      isQuietHoursEnabled: true,
      quietHoursStart: '00:00',
      quietHoursEnd: '23:59',
      quietHoursTimezone: 'UTC',
    });

    lowStockArrives();

    expect(drawn()).toEqual([]);
  });

  it('is not drawn when its toggle is off', () => {
    drawingFor({ isLowStockAlertsEnabled: false });

    lowStockArrives();

    expect(drawn()).toEqual([]);
  });

  // The OS draws the APNs alert for the same notification.
  it('is not drawn on iOS', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    drawingFor();

    lowStockArrives();

    expect(drawn()).toEqual([]);
  });
});
