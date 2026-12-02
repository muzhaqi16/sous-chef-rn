/**
 * The OS badge follows the cached unread count.
 *
 * Exercised against a real `InMemoryCache` rather than a mocked store
 * subscription: the count is server state now, and the property that matters —
 * "a not-yet-loaded count must not be applied as 0" — is a fact about reading
 * an empty cache, which a mock would only restate.
 */
import notifee from 'react-native-notify-kit';
import type { InMemoryCache } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { NotificationSummaryDocument } from '#features/notifications/graphql/notifications.generated';
import { NotificationSummaryReadersFragmentDoc } from '#graphql/readers/notificationSummaryReaders.generated';
import { logger } from '#utils/environment';

jest.mock('react-native-notify-kit', () => ({
  __esModule: true,
  default: { setBadgeCount: jest.fn().mockResolvedValue(undefined) },
}));

// A getter, not a captured value: the module under test imports `client` at
// load time, which is before `mockCache` is assigned. Reading it lazily is what
// lets each test start from a fresh cache.
let mockCache: InMemoryCache;
jest.mock('#app/apolloClient', () => ({
  get client() {
    return { cache: mockCache };
  },
}));

import { setupBadgeSync } from '../badgeSync';
import { seedFragment, seedQuery } from '#/test-utils/apolloMockProvider';

const mockSetBadgeCount = notifee.setBadgeCount as jest.Mock;

const writeCount = (count: number) =>
  seedQuery(mockCache, {
    query: NotificationSummaryDocument,
    data: {
      __typename: 'Query',
      me: {
        __typename: 'User',
        id: 'me',
        notificationSummary: {
          __typename: 'NotificationSummary',
          id: 'me',
          unreadCount: count,
          hasUrgent: false,
        },
      },
    },
  });

describe('setupBadgeSync', () => {
  let teardown: () => void = () => {};

  beforeEach(() => {
    jest.clearAllMocks();
    mockCache = makeCache();
  });

  afterEach(() => teardown());

  // No hydration gate is needed. A cold start reads an empty cache, which is
  // distinguishable from a real 0 — so there is no window where a default value
  // could stomp a badge the server set on delivery.
  it('applies nothing while the count is unknown', () => {
    teardown = setupBadgeSync();

    expect(mockSetBadgeCount).not.toHaveBeenCalled();
  });

  it('applies the count once it lands in the cache', async () => {
    teardown = setupBadgeSync();

    writeCount(3);
    await Promise.resolve();

    expect(mockSetBadgeCount).toHaveBeenCalledWith(3);
  });

  it('applies a count already present when it starts', () => {
    writeCount(5);

    teardown = setupBadgeSync();

    expect(mockSetBadgeCount).toHaveBeenCalledWith(5);
  });

  it('applies each change, including a clear to zero', async () => {
    writeCount(2);
    teardown = setupBadgeSync();
    mockSetBadgeCount.mockClear();

    writeCount(0);
    await Promise.resolve();

    expect(mockSetBadgeCount).toHaveBeenCalledWith(0);
  });

  // Sign-out runs `client.clearStore()`, after which the read misses again.
  // Before, that read returned early and left the previous user's count on the
  // app icon for whoever signed in next.
  it('clears the badge when the store is cleared after a count was applied', async () => {
    writeCount(7);
    teardown = setupBadgeSync();
    mockSetBadgeCount.mockClear();

    await mockCache.reset();
    await Promise.resolve();

    expect(mockSetBadgeCount).toHaveBeenCalledWith(0);
  });

  // A notification write's payload states the summary; it lands on the
  // normalized entity, never through `me.notificationSummary` itself.
  it("applies the count a write's payload states", async () => {
    writeCount(4);
    teardown = setupBadgeSync();
    mockSetBadgeCount.mockClear();

    seedFragment(mockCache, {
      id: 'NotificationSummary:me',
      fragment: NotificationSummaryReadersFragmentDoc,
      data: {
        __typename: 'NotificationSummary',
        id: 'me',
        unreadCount: 7,
        hasUrgent: false,
      },
    });
    await Promise.resolve();

    expect(mockSetBadgeCount).toHaveBeenCalledWith(7);
  });

  it('does not re-apply an unchanged count', async () => {
    writeCount(4);
    teardown = setupBadgeSync();
    mockSetBadgeCount.mockClear();

    writeCount(4);
    await Promise.resolve();

    expect(mockSetBadgeCount).not.toHaveBeenCalled();
  });

  it('logs and does not throw when setBadgeCount rejects', async () => {
    mockSetBadgeCount.mockRejectedValueOnce(new Error('no permission'));

    expect(() => {
      writeCount(2);
      teardown = setupBadgeSync();
    }).not.toThrow();

    await Promise.resolve();
    await Promise.resolve();

    expect(logger.error).toHaveBeenCalledWith(
      'setBadgeCount failed:',
      expect.any(Error),
    );
  });

  it('stops applying after teardown', async () => {
    writeCount(1);
    const stop = setupBadgeSync();
    mockSetBadgeCount.mockClear();

    stop();
    writeCount(9);
    await Promise.resolve();

    expect(mockSetBadgeCount).not.toHaveBeenCalled();
  });
});
