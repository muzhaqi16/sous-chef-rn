/**
 * The OS badge follows the unread count over the account's notification rows.
 * The property that matters is that a count not read yet is never applied as
 * 0, which only a real replica, empty or not, shows.
 */
import notifee from 'react-native-notify-kit';
import { anAccount } from '#/test-utils/builders/account';
import { aNotification } from '#/test-utils/builders/notification';
import { seedDevice } from '#/test-utils/builders/seed';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { logger } from '#utils/environment';
import { setupBadgeSync } from '../badgeSync';

jest.mock('react-native-notify-kit', () => ({
  __esModule: true,
  default: { setBadgeCount: jest.fn().mockResolvedValue(undefined) },
}));

const badge = jest.mocked(notifee.setBadgeCount);

const unread = (...ids: string[]) => ids.map(id => aNotification({ id }));
/** The account read whole: its notifications are all the device holds. */
const ME = anAccount({ id: 'me' });

describe('setupBadgeSync', () => {
  let teardown: () => void = () => {};

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    teardown();
  });

  // A cold start leaves the badge the server set on delivery until the
  // account's notifications are held.
  it('applies nothing while the notifications are not held', () => {
    seedDevice(...unread('n1'));

    teardown = setupBadgeSync();

    expect(badge).not.toHaveBeenCalled();
  });

  it('applies the count once the account is read whole', () => {
    seedDevice();
    teardown = setupBadgeSync();

    seedDevice(...unread('n1', 'n2', 'n3'), ME);

    expect(badge).toHaveBeenLastCalledWith(3);
  });

  it('applies a count already held when it starts', () => {
    seedDevice(...unread('n1', 'n2'), ME);

    teardown = setupBadgeSync();

    expect(badge).toHaveBeenCalledWith(2);
  });

  it('follows a replica opened after it starts', () => {
    teardown = setupBadgeSync();

    seedDevice(...unread('n1'), ME);

    expect(badge).toHaveBeenLastCalledWith(1);
  });

  it('applies each change, a clear to zero included', () => {
    seedDevice(...unread('n1'), ME);
    teardown = setupBadgeSync();
    badge.mockClear();

    seedDevice(aNotification({ id: 'n1', read: true }));

    expect(badge).toHaveBeenCalledWith(0);
  });

  // A session end empties the replica; the last person's count must not stay
  // on the icon for whoever signs in next.
  it('clears the badge when the session ends', () => {
    seedDevice(...unread('n1', 'n2'), ME);
    teardown = setupBadgeSync();
    badge.mockClear();

    resetSessionScopedStores();

    expect(badge).toHaveBeenCalledWith(0);
  });

  it('does not re-apply an unchanged count', () => {
    seedDevice(...unread('n1'), ME);
    teardown = setupBadgeSync();
    badge.mockClear();

    seedDevice(...unread('n1'));

    expect(badge).not.toHaveBeenCalled();
  });

  it('logs and does not throw when setBadgeCount rejects', async () => {
    badge.mockRejectedValueOnce(new Error('no permission'));
    seedDevice(...unread('n1'), ME);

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
    seedDevice(...unread('n1'), ME);
    const stop = setupBadgeSync();
    badge.mockClear();

    stop();
    seedDevice(aNotification({ id: 'n1', read: true }));

    expect(badge).not.toHaveBeenCalled();
  });
});
