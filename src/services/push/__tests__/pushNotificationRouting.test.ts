import { act, screen } from '@testing-library/react-native';
import {
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { routeNotificationTap } from '../pushNotificationRouting';
import { useNotificationStore } from '#features/notifications/store/notificationStore';

const tap = (data: Parameters<typeof routeNotificationTap>[0]) => {
  act(() => {
    routeNotificationTap(data);
  });
};

/** Whether `text` is anywhere in the stack, shown or not. */
const held = (text: string) =>
  screen.queryByText(text, { includeHiddenElements: true }) !== null;

const tabs = {
  Pantry: standInText('Home', {
    screen: 'Pantry',
    params: { screen: 'PantryMain' },
  }),
  ShoppingList: standInText('Home', {
    screen: 'ShoppingList',
    params: { screen: 'ShoppingListMain' },
  }),
  Recipe: standInText('Home', {
    screen: 'Recipe',
    params: { screen: 'RecipeMain' },
  }),
};
/** The tab's main screen, under the tabs. */
const tabShown = (tab: keyof typeof tabs) => screen.getByText(tabs[tab]);
// The detail lives in the Notifications stack: a root navigate never reaches an
// unfocused child, so the stack is named first.
const detailShown = (id: string) =>
  screen.getByText(
    standInText('Notifications', {
      screen: 'NotificationDetail',
      params: { id },
    }),
  );
const feedShown = () =>
  screen.getByText(
    standInText('Notifications', { screen: 'NotificationList' }),
  );

describe('routeNotificationTap', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useNotificationStore.getState().noteOpenedFromPush(null);
    // The app is open on some screen when the tap arrives.
    renderScreenOnDevice(
      standIn,
      { name: 'Profile' },
      {
        screens: {
          Home: standIn,
          Notifications: standIn,
          PantryAnalytics: standIn,
        },
      },
    );
  });

  it('opens the detail of a notification no feature claims, when the push names it', () => {
    tap({ category: 'HOME', notificationId: 'n1' });

    expect(detailShown('n1')).toBeVisible();
  });

  // Marked read once the signed-in app is there, as a tap in the list is.
  it('leaves the notification a push names to be marked read', () => {
    tap({ category: 'PANTRY', notificationId: 'n2' });

    expect(useNotificationStore.getState().openedFromPush).toBe('n2');
  });

  it('marks nothing for a summary push, which names no one notification', () => {
    tap({ notificationId: 'summary-1' });

    expect(useNotificationStore.getState().openedFromPush).toBeNull();
  });

  it('routes a SHOPPING notification to the shopping list', () => {
    tap({ category: 'SHOPPING' });

    expect(tabShown('ShoppingList')).toBeVisible();
  });

  it('routes a PANTRY notification to the pantry', () => {
    tap({ category: 'PANTRY' });

    expect(tabShown('Pantry')).toBeVisible();
  });

  it('opens the weekly digest on the week it sums up, over analytics already open', () => {
    const digest = {
      category: 'PANTRY',
      type: 'WEEKLY_DIGEST',
      notificationId: 'n3',
      periodStart: '2026-12-07',
      periodEnd: '2026-12-14',
    };
    const week = standInText('PantryAnalytics', {
      dateRange: { startsOn: '2026-12-07', endsOn: '2026-12-13' },
    });

    tap(digest);
    expect(screen.getByText(week)).toBeVisible();
    tap(digest);

    expect(
      screen.getAllByText(week, { includeHiddenElements: true }),
    ).toHaveLength(2);
  });

  it('opens a weekly digest that states no days on the last week', () => {
    tap({ category: 'PANTRY', type: 'WEEKLY_DIGEST' });

    expect(
      screen.getByText(
        standInText('PantryAnalytics', { dateRange: 'LAST_WEEK' }),
      ),
    ).toBeVisible();
  });

  it('routes a RECIPE notification to the recipes tab', () => {
    tap({ category: 'RECIPE' });

    expect(tabShown('Recipe')).toBeVisible();
  });

  it('matches the category case-insensitively', () => {
    tap({ category: 'pantry' });

    expect(tabShown('Pantry')).toBeVisible();
  });

  it('opens the feed for home/system categories', () => {
    tap({ category: 'SYSTEM' });

    expect(feedShown()).toBeVisible();
  });

  it('opens the feed when no category is present', () => {
    tap({ notificationId: 'n1' });

    expect(feedShown()).toBeVisible();
  });

  it('opens the feed for null/undefined data instead of crashing', () => {
    tap(null);
    expect(feedShown()).toBeVisible();
    tap(undefined);

    expect(feedShown()).toBeVisible();
  });

  it('ignores a non-string category value', () => {
    // Notifee payloads can technically carry non-string values.
    const payload: Record<string, unknown> = { category: 42 };
    tap(payload);

    expect(feedShown()).toBeVisible();
  });
  /**
   * `notificationId` is OPTIONAL on the wire. `readPushMessage` reads
   * `data.notificationId || message.messageId` precisely because an ordinary
   * push can arrive without it — an alternate sender, a nested APNs payload, a
   * Notifee local notification. So its absence says nothing about coalescing,
   * and treating it as a claim drops the deep link for every payload that
   * merely omits it.
   */
  describe('a payload carrying no notificationId', () => {
    it('still deep-links on its category', () => {
      tap({ category: 'PANTRY' });

      expect(tabShown('Pantry')).toBeVisible();
    });

    it('deep-links a locally raised notification', () => {
      // Notifee builds this one on-device; there is no server id to carry.
      tap({ category: 'SHOPPING' });

      expect(tabShown('ShoppingList')).toBeVisible();
    });

    it('never routes on sourceId', () => {
      // `sourceId` names one entity; the category is what maps to a screen.
      tap({ sourceId: 'pib_first' });

      expect(feedShown()).toBeVisible();
      expect(held('Home')).toBe(false);
    });
  });

  describe('a summary push', () => {
    // Several deferred notifications delivered as one: the API names only the
    // set, so no row's category can pull the tap into that row's tab.
    it('opens the feed', () => {
      tap({
        coalescedCount: '3',
        coalescedTypes: '["EXPIRY_REMINDER","LOW_STOCK"]',
      });

      expect(feedShown()).toBeVisible();
      expect(held('Home')).toBe(false);
    });
  });

  describe('a payload the sender did not fully populate', () => {
    it('deep-links on category alone', () => {
      tap({ category: 'PANTRY' });

      expect(tabShown('Pantry')).toBeVisible();
    });

    it('ignores an unmodelled correlation key', () => {
      tap({
        category: 'PANTRY',
        notificationId: 'n1',
        sourceId: 'pib_1',
        sourceType: 'PANTRY_ITEM_BATCH',
        type: 'LOW_STOCK',
      });

      expect(tabShown('Pantry')).toBeVisible();
    });
  });
});
