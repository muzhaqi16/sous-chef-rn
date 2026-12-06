import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { drained } from '#/test-utils/drainTimers';
import { useNotifications } from '../useNotifications';

const mockSyncMarkAsRead = jest.fn();
const mockSyncDelete = jest.fn();
const mockSyncMarkAllAsRead = jest.fn();
const mockSyncClearRead = jest.fn();

jest.mock('../useNotificationSync', () => ({
  useNotificationSync: () => ({
    syncMarkAsRead: mockSyncMarkAsRead,
    syncDelete: mockSyncDelete,
    syncMarkAllAsRead: mockSyncMarkAllAsRead,
    syncClearRead: mockSyncClearRead,
  }),
}));

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useNotifications', () => {
  // The hook is only the write side. Its read side — the feed, the unread
  // count — is `useNotificationHistory` reading the Apollo cache, so there is
  // nothing here that could disagree with what the list renders.
  it('exposes the four write actions and no feed of its own', () => {
    const { result } = renderHookWithApollo(() => useNotifications());

    expect(typeof result.current.handleMarkAsRead).toBe('function');
    expect(typeof result.current.handleMarkAllAsRead).toBe('function');
    expect(typeof result.current.handleRemoveNotification).toBe('function');
    expect(typeof result.current.handleClearRead).toBe('function');
    expect(result.current).not.toHaveProperty('notifications');
    expect(result.current).not.toHaveProperty('unreadCount');
  });

  it('handleMarkAllAsRead calls syncMarkAllAsRead', async () => {
    const { result } = renderHookWithApollo(() => useNotifications());

    await drained(() => result.current.handleMarkAllAsRead());

    expect(mockSyncMarkAllAsRead).toHaveBeenCalled();
  });
});
