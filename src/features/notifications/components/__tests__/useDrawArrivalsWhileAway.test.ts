import { Platform } from 'react-native';
import notifee from 'react-native-notify-kit';
import { act } from '@testing-library/react-native';
import {
  anAccount,
  type NotificationPreferencesSeed,
} from '#/test-utils/builders/account';
import { aNotification } from '#/test-utils/builders/notification';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { useDrawArrivalsWhileAway } from '../useDrawArrivalsWhileAway';

/** A low-stock alert a live pull brings, and the draw it starts has reached the tray. */
const lowStockArrives = () =>
  act(async () => {
    seedDevice(aNotification({ id: 'n1', arrived: true }));
  });

/** The titles the tray was handed to draw. */
const drawn = () =>
  jest
    .mocked(notifee.displayNotification)
    .mock.calls.map(([shown]) => shown.title);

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
  it('is drawn in the tray in the person’s words', async () => {
    drawingFor();

    await lowStockArrives();

    expect(drawn()).toEqual(['Low stock']);
  });

  it('is not drawn while the app is open', async () => {
    memoryLifecycle().moveTo('active');
    drawingFor();

    await lowStockArrives();

    expect(drawn()).toEqual([]);
  });

  it('is not drawn in quiet hours', async () => {
    drawingFor({
      isQuietHoursEnabled: true,
      quietHoursStart: '00:00',
      quietHoursEnd: '23:59',
      quietHoursTimezone: 'UTC',
    });

    await lowStockArrives();

    expect(drawn()).toEqual([]);
  });

  it.each([
    ['its toggle', { isLowStockAlertsEnabled: false }],
    ['push', { isPushEnabled: false }],
  ])('is not drawn when %s is off', async (_, choices) => {
    drawingFor(choices);

    await lowStockArrives();

    expect(drawn()).toEqual([]);
  });

  // The OS draws the APNs alert for the same notification.
  it('is not drawn on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    drawingFor();

    await lowStockArrives();

    expect(drawn()).toEqual([]);
  });
});
