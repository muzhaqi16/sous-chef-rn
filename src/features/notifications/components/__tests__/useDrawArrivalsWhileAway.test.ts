import { Platform } from 'react-native';
import { act } from '@testing-library/react-native';
import {
  landListSeed,
  renderHookWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import type { AccountFields } from '#entities/user/accountRows.generated';
import { NOTIFICATION_TABLE } from '#entities/user/accountRows.generated';
import { notificationsArrived } from '#entities/user/notificationArrivals';
import {
  ExpirationFrequency,
  NotificationCategory,
  NotificationType,
} from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { useStore } from '#store';
import { showLocalNotification } from '#services/notifications/localNotificationHelper';
import { useDrawArrivalsWhileAway } from '../useDrawArrivalsWhileAway';

jest.mock('#services/notifications/localNotificationHelper');

type Preferences = NonNullable<AccountFields['notificationPreferences']>;

const preferences = (overrides: Partial<Preferences> = {}): Preferences => ({
  __typename: 'NotificationPreferences',
  id: 'pref-1',
  emailEnabled: false,
  pushEnabled: true,
  expirationNotifications: true,
  expirationNotificationFrequency: ExpirationFrequency.DailyMorning,
  expirationDaysThreshold: 3,
  lowStockAlerts: true,
  pantryChanges: false,
  shoppingListUpdates: false,
  collaborationInvites: true,
  homeInvites: true,
  sharedListUpdates: false,
  recipeRecommendations: false,
  mealPlanReminders: false,
  cookingReminders: false,
  weeklyDigest: false,
  monthlyReport: false,
  quietHoursEnabled: false,
  quietHoursStart: '00:00',
  quietHoursEnd: '23:59',
  quietHoursTimezone: 'UTC',
  ...overrides,
});

/** A low-stock alert lands from a live pull, as the account feed reports it. */
const lowStockArrives = () => {
  landListSeed({
    __typename: 'Notification',
    id: 'n1',
    type: NotificationType.LowStock,
    category: NotificationCategory.Pantry,
    isAuthoredContent: false,
    data: {
      __typename: 'LowStockNotificationData',
      itemName: 'Rice',
      currentQuantity: 2,
    },
  });
  const store = heldReplica();
  if (!store) throw new Error('The replica is not open');
  act(() => {
    notificationsArrived(store, [{ table: NOTIFICATION_TABLE.name, id: 'n1' }]);
  });
};

const drawn = () =>
  jest.mocked(showLocalNotification).mock.calls.map(([shown]) => shown.title);

const drawingFor = (held: Partial<Preferences> = {}) => {
  seedAccount({ id: 'user-1', notificationPreferences: preferences(held) });
  return renderHookWithApollo(() => useDrawArrivalsWhileAway(true));
};

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
  });
  jest.replaceProperty(Platform, 'OS', 'android');
  openReplicaForSeeds();
  memoryLifecycle().moveTo('background');
});

afterEach(() => {
  memoryLifecycle().moveTo('active');
  useStore.setState({ user: null });
  dropReplicaForSeeds();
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
    drawingFor({ quietHoursEnabled: true });

    lowStockArrives();

    expect(drawn()).toEqual([]);
  });

  it('is not drawn when its toggle is off', () => {
    drawingFor({ lowStockAlerts: false });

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
