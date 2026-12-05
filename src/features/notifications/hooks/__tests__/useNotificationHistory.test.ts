import { act } from '@testing-library/react-native';
import {
  landListSeed,
  renderHookWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { NOTIFICATION_TABLE } from '#entities/user/accountRows.generated';
import {
  NotificationCategory,
  NotificationStatus,
} from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { useNotificationHistory } from '../useNotificationHistory';

const notification = (
  id: string,
  category: NotificationCategory,
  sentAt: string,
) => ({
  __typename: 'Notification',
  id,
  category,
  sentAt,
  status: NotificationStatus.Sent,
  readAt: null,
});

beforeEach(() => {
  openReplicaForSeeds();
  landListSeed([
    notification('n1', NotificationCategory.Pantry, '2026-12-01T09:00:00Z'),
    notification('n2', NotificationCategory.Shopping, '2026-12-03T09:00:00Z'),
  ]);
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('useNotificationHistory', () => {
  it('shows the held notifications, newest first', () => {
    seedAccount({ id: 'u1' });
    const { result } = renderHookWithApollo(() => useNotificationHistory(null));

    expect(result.current.notifications.map(n => n.id)).toEqual(['n2', 'n1']);
    expect(result.current.state).toBe('ready');
  });

  it('narrows the held notifications to a category, offline too', () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    seedAccount({ id: 'u1' });
    const { result } = renderHookWithApollo(() =>
      useNotificationHistory(NotificationCategory.Shopping),
    );

    expect(result.current.notifications.map(n => n.id)).toEqual(['n2']);
  });

  it('says a feed not read whole yet is loading, never empty', () => {
    seedAccount({ id: 'u1' }, { held: false });
    const { result } = renderHookWithApollo(() =>
      useNotificationHistory(NotificationCategory.System),
    );

    expect(result.current.state).toBe('loading');
  });

  it('says a feed not read whole yet is offline when the device is', () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    seedAccount({ id: 'u1' }, { held: false });
    const { result } = renderHookWithApollo(() =>
      useNotificationHistory(NotificationCategory.System),
    );

    expect(result.current.state).toBe('offline');
  });

  it('shows a notification read once its row changes', () => {
    seedAccount({ id: 'u1' });
    const { result } = renderHookWithApollo(() => useNotificationHistory(null));
    expect(result.current.notifications.map(n => n.isRead)).toEqual([
      false,
      false,
    ]);

    act(() => {
      landListRows([
        {
          table: NOTIFICATION_TABLE.name,
          row: {
            id: 'n1',
            status: NotificationStatus.Read,
            readAt: '2026-12-04T09:00:00Z',
          },
        },
      ]);
    });

    expect(result.current.notifications.map(n => n.isRead)).toEqual([
      false,
      true,
    ]);
  });
});
