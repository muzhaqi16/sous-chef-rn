/**
 * The OS badge follows the unread count over the account's notification rows.
 * The property that matters is that a count not read yet is never applied as
 * 0, which only a real replica, empty or not, shows.
 */
import notifee from 'react-native-notify-kit';
import { landListSeed, seedAccount } from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { NOTIFICATION_TABLE } from '#entities/user/accountRows.generated';
import { NotificationStatus } from '#graphql/generated/schemaTypes';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { logger } from '#utils/environment';
import { setupBadgeSync } from '../badgeSync';

jest.mock('react-native-notify-kit', () => ({
  __esModule: true,
  default: { setBadgeCount: jest.fn().mockResolvedValue(undefined) },
}));

const mockSetBadgeCount = notifee.setBadgeCount as jest.Mock;

const unread = (...ids: string[]) =>
  landListSeed(
    ids.map(id => ({
      __typename: 'Notification',
      id,
      status: NotificationStatus.Sent,
    })),
  );

const markRead = (id: string) =>
  landListRows([
    {
      table: NOTIFICATION_TABLE.name,
      row: { id, status: NotificationStatus.Read },
    },
  ]);

describe('setupBadgeSync', () => {
  let teardown: () => void = () => {};

  beforeEach(() => {
    jest.clearAllMocks();
    openReplicaForSeeds();
  });

  afterEach(() => {
    teardown();
    dropReplicaForSeeds();
  });

  // A cold start leaves the badge the server set on delivery until the
  // account's notifications are held.
  it('applies nothing while the notifications are not held', () => {
    unread('n1');
    seedAccount({ id: 'me' }, { held: false });

    teardown = setupBadgeSync();

    expect(mockSetBadgeCount).not.toHaveBeenCalled();
  });

  it('applies the count once the account is read whole', () => {
    teardown = setupBadgeSync();

    unread('n1', 'n2', 'n3');
    seedAccount({ id: 'me' });

    expect(mockSetBadgeCount).toHaveBeenLastCalledWith(3);
  });

  it('applies a count already held when it starts', () => {
    unread('n1', 'n2');
    seedAccount({ id: 'me' });

    teardown = setupBadgeSync();

    expect(mockSetBadgeCount).toHaveBeenCalledWith(2);
  });

  it('follows a replica opened after it starts', () => {
    dropReplicaForSeeds();
    teardown = setupBadgeSync();

    openReplicaForSeeds();
    unread('n1');
    seedAccount({ id: 'me' });

    expect(mockSetBadgeCount).toHaveBeenLastCalledWith(1);
  });

  it('applies each change, a clear to zero included', () => {
    unread('n1');
    seedAccount({ id: 'me' });
    teardown = setupBadgeSync();
    mockSetBadgeCount.mockClear();

    markRead('n1');

    expect(mockSetBadgeCount).toHaveBeenCalledWith(0);
  });

  // A session end empties the replica; the last person's count must not stay
  // on the icon for whoever signs in next.
  it('clears the badge when the session ends', () => {
    unread('n1', 'n2');
    seedAccount({ id: 'me' });
    teardown = setupBadgeSync();
    mockSetBadgeCount.mockClear();

    resetSessionScopedStores();

    expect(mockSetBadgeCount).toHaveBeenCalledWith(0);
  });

  it('does not re-apply an unchanged count', () => {
    unread('n1');
    seedAccount({ id: 'me' });
    teardown = setupBadgeSync();
    mockSetBadgeCount.mockClear();

    unread('n1');

    expect(mockSetBadgeCount).not.toHaveBeenCalled();
  });

  it('logs and does not throw when setBadgeCount rejects', async () => {
    mockSetBadgeCount.mockRejectedValueOnce(new Error('no permission'));
    unread('n1');
    seedAccount({ id: 'me' });

    expect(() => {
      teardown = setupBadgeSync();
    }).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();

    expect(logger.error).toHaveBeenCalledWith(
      'setBadgeCount failed:',
      expect.any(Error),
    );
  });

  it('stops applying after teardown', () => {
    unread('n1');
    seedAccount({ id: 'me' });
    const stop = setupBadgeSync();
    mockSetBadgeCount.mockClear();

    stop();
    markRead('n1');

    expect(mockSetBadgeCount).not.toHaveBeenCalled();
  });
});
