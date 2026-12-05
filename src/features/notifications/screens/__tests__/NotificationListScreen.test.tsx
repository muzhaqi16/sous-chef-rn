import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { useStore } from '#store';
import { kitTestIDs } from '#components/testIDs';
import {
  recordMock,
  renderWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { operationLog } from '#/test-utils/operationLog';
import { withDeadline } from '#/test-utils/cacheWaits';
import {
  NotificationCategory,
  NotificationStatus,
  NotificationType,
  Priority,
} from '#graphql/generated/schemaTypes';
import {
  DeleteNotificationDocument,
  MarkNotificationAsReadDocument,
} from '#features/notifications/graphql/notificationMutations.generated';
import {
  BulkDeleteNotificationsDocument,
  MarkAllNotificationsAsReadDocument,
} from '#features/notifications/graphql/bulkNotificationMutations.generated';
import {
  NOTIFICATION_TABLE,
  type NotificationRow,
} from '#entities/user/accountRows.generated';
import { notificationsTestIDs } from '#features/notifications/testIDs';
import { NotificationListScreen } from '../NotificationListScreen';

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#hooks/performance/useScreenTransition');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const ME = 'user-1';

let log = operationLog();

type Row = NotificationRow;

/** A notification as the account's feed lands it, sent now unless it says when. */
const row = (overrides: Partial<Row> & Pick<Row, 'id'>): Row => ({
  type: NotificationType.MonthlyReport,
  isAuthoredContent: false,
  status: NotificationStatus.Sent,
  priority: Priority.Normal,
  title: null,
  message: null,
  data: {
    __typename: 'MonthlyReportNotificationData',
    purchaseCount: 12,
    recipesCooked: 4,
    wastedItemCount: 1,
  },
  category: NotificationCategory.System,
  sentAt: new Date().toISOString(),
  expiresAt: null,
  sourceId: null,
  sourceType: null,
  pantryItemId: null,
  actionUrl: null,
  readAt: null,
  ...overrides,
});

const report = (overrides: Partial<Row> = {}) =>
  row({ id: 'report', ...overrides });

const lowStock = (overrides: Partial<Row> = {}) =>
  row({
    id: 'low',
    type: NotificationType.LowStock,
    category: NotificationCategory.Pantry,
    data: {
      __typename: 'LowStockNotificationData',
      itemName: 'Milk',
      currentQuantity: 1,
    },
    ...overrides,
  });

const invitation = (overrides: Partial<Row> = {}) =>
  row({
    id: 'invite',
    type: NotificationType.HomeInvitation,
    category: NotificationCategory.Home,
    data: {
      __typename: 'HomeInvitationNotificationData',
      homeName: 'Beach house',
      inviterName: 'Sam',
      inviteId: 'invite-1',
      token: 'token-1',
    },
    ...overrides,
  });

const markedRead = (id: string, { held = false } = {}) =>
  recordMock(MarkNotificationAsReadDocument, {
    held,
    data: {
      markNotificationAsRead: {
        __typename: 'MarkNotificationAsReadPayload',
        notification: {
          __typename: 'Notification',
          id,
          status: NotificationStatus.Read,
        },
      },
    },
  });

const deleted = () =>
  recordMock(DeleteNotificationDocument, {
    data: {
      deleteNotification: {
        __typename: 'DeleteNotificationPayload',
        converged: false,
      },
    },
  });

const deletedMany = () =>
  recordMock(BulkDeleteNotificationsDocument, {
    data: {
      bulkDeleteNotifications: {
        __typename: 'BulkDeleteNotificationsPayload',
        summary: { __typename: 'BulkSummary', total: 1 },
      },
    },
  });

const allMarkedRead = () =>
  recordMock(MarkAllNotificationsAsReadDocument, {
    data: {
      markAllNotificationsAsRead: {
        __typename: 'MarkAllNotificationsAsReadPayload',
        summary: { __typename: 'BulkSummary', total: 1 },
      },
    },
  });

/**
 * The screen over the notifications the device holds; `held: false` is an
 * account whose feed has not read them whole yet.
 */
function openList(
  rows: Row[],
  answers: ReturnType<typeof recordMock>[] = [],
  { held = true }: { held?: boolean } = {},
) {
  landListRows(
    rows.map(each => ({ table: NOTIFICATION_TABLE.name, row: { ...each } })),
  );
  seedAccount({ id: ME }, { held });
  renderWithApollo(<NotificationListScreen />, {
    links: [log.link],
    operationMocks: answers.map(answer => answer.mock),
  });
}

/** Resolves once `fn` is called, failing with `what` if it never is. */
const calledOnce = (fn: jest.Mock, what: string) =>
  withDeadline(
    done => {
      fn.mockImplementation(() => done());
      return () => fn.mockImplementation(() => undefined);
    },
    () => `${what} never happened`,
  );

const goOffline = () =>
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: false });
  });

const pickCategory = (category: NotificationCategory) =>
  fireEvent.press(
    screen.getByTestId(
      kitTestIDs.filterTab(notificationsTestIDs.filterTabs, category),
    ),
  );

afterEach(() => {
  dropReplicaForSeeds();
});

beforeEach(() => {
  jest.clearAllMocks();
  openReplicaForSeeds();
  log = operationLog();
  useStore.setState({
    user: {
      id: ME,
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    isOnline: true,
    apiReachable: null,
  });
});

describe('the feed', () => {
  it('shows each notification under the day it came', () => {
    openList([report()]);

    expect(screen.getByText(t('labels.today'))).toBeTruthy();
    expect(
      screen.getByText(t('notifications.copy.title.MONTHLY_REPORT')),
    ).toBeTruthy();
  });

  it('counts the unread urgent ones above the list', () => {
    openList([report({ priority: Priority.Urgent })]);

    expect(
      screen.getByText(t('notifications.urgentUnread', { count: 1 })),
    ).toBeTruthy();
  });

  it('says there are none when the account holds none', () => {
    openList([]);

    expect(screen.getByText(t('empty.noNotifications'))).toBeTruthy();
    expect(screen.queryByText(t('notifications.markAllRead'))).toBeNull();
  });

  it('says it is loading while the feed is not read whole, not that there are none', () => {
    openList([], [], { held: false });

    expect(screen.getByTestId(kitTestIDs.stateLoading)).toBeTruthy();
    expect(screen.queryByText(t('empty.noNotifications'))).toBeNull();
  });

  it('says it is offline when the feed is not read whole, not that there are none', () => {
    goOffline();
    openList([], [], { held: false });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    expect(screen.queryByText(t('empty.noNotifications'))).toBeNull();
  });
});

describe('a category', () => {
  it('narrows what the device holds', () => {
    openList([report(), lowStock()]);

    pickCategory(NotificationCategory.Pantry);

    expect(
      screen.getByText(t('notifications.copy.title.LOW_STOCK')),
    ).toBeTruthy();
    expect(
      screen.queryByText(t('notifications.copy.title.MONTHLY_REPORT')),
    ).toBeNull();
  });

  it('narrows what the device holds offline too', () => {
    openList([report(), lowStock()]);
    goOffline();

    pickCategory(NotificationCategory.Pantry);

    expect(
      screen.getByText(t('notifications.copy.title.LOW_STOCK')),
    ).toBeTruthy();
  });
});

describe('pressing a notification', () => {
  it('marks it read', async () => {
    const read = markedRead('report');
    openList([report()], [read]);

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.MONTHLY_REPORT')),
    );
    await act(() => log.landed(MarkNotificationAsReadDocument));

    expect(read.fired).toEqual([{ input: { id: 'report' } }]);
  });

  it('opens its detail at once, before the server answers the read', async () => {
    const read = markedRead('report', { held: true });
    openList([report()], [read]);
    const opened = calledOnce(
      mockNav.toNotificationDestination,
      'opening the detail',
    );

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.MONTHLY_REPORT')),
    );
    await opened;

    expect(mockNav.toNotificationDestination).toHaveBeenCalledWith({
      kind: 'detail',
      id: 'report',
    });
    read.release();
    await act(() => log.landed(MarkNotificationAsReadDocument));
  });

  // As tapping its push does: a feature's notification opens that feature.
  it('opens the pantry for a pantry notification, not its detail', async () => {
    openList([lowStock({ status: NotificationStatus.Read })]);
    const opened = calledOnce(
      mockNav.toNotificationDestination,
      'opening the pantry',
    );

    fireEvent.press(screen.getByText(t('notifications.copy.title.LOW_STOCK')));
    await opened;

    expect(mockNav.toNotificationDestination).toHaveBeenCalledWith({
      kind: 'feature',
      tab: 'Pantry',
      screen: 'PantryMain',
    });
  });

  it('offers to answer an invitation at once', async () => {
    const read = markedRead('invite', { held: true });
    openList([invitation()], [read]);

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.HOME_INVITATION')),
    );

    expect(
      screen.getByText(t('labels.invitedBy', { name: 'Sam' })),
    ).toBeVisible();
    expect(mockNav.toNotificationDestination).not.toHaveBeenCalled();
    read.release();
    await act(() => log.landed(MarkNotificationAsReadDocument));
  });
});

describe('the list actions', () => {
  it('dismiss one notification', async () => {
    const dismissed = deleted();
    openList([report()], [dismissed]);

    fireEvent.press(screen.getByLabelText(t('notifications.dismissA11y')));
    await act(() => log.landed(DeleteNotificationDocument));

    expect(dismissed.fired).toEqual([{ input: { id: 'report' } }]);
  });

  it('mark them all read', async () => {
    const markAll = allMarkedRead();
    openList([report()], [markAll]);

    fireEvent.press(screen.getByText(t('notifications.markAllRead')));
    await act(() => log.landed(MarkAllNotificationsAsReadDocument));

    expect(markAll.fired).toHaveLength(1);
  });

  it('clear only the read ones', async () => {
    const cleared = deletedMany();
    openList(
      [
        lowStock({ status: NotificationStatus.Read }),
        report({ status: NotificationStatus.Sent }),
      ],
      [cleared],
    );

    fireEvent.press(screen.getByText(t('labels.clearRead')));
    await act(() => log.landed(BulkDeleteNotificationsDocument));

    expect(cleared.fired).toEqual([{ input: { ids: ['low'] } }]);
  });

  it('open the settings', async () => {
    openList([]);

    fireEvent.press(screen.getByLabelText(t('a11y.notificationSettings')));

    expect(mockNav.toNotificationSettings).toHaveBeenCalled();
  });
});
