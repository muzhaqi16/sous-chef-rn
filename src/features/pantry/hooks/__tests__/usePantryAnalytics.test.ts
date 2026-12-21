import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  GetPantryLedgerAnalyticsDocument,
  GetPantryUsageAnalyticsDocument,
  GetPantryWasteAnalyticsDocument,
} from '#features/pantry/graphql/pantry.generated';
import { useStore } from '#store';
import { usePantryAnalytics } from '../usePantryAnalytics';

const READS = [
  GetPantryUsageAnalyticsDocument,
  GetPantryWasteAnalyticsDocument,
  GetPantryLedgerAnalyticsDocument,
];

beforeEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

/** A server that states each tab's period. */
const answering = () =>
  new EdgeServer()
    .answers(GetPantryUsageAnalyticsDocument, {
      pantry: { id: 'p1', usageAnalytics: { totalUsageCount: 42 } },
    })
    .answers(GetPantryWasteAnalyticsDocument, {
      pantry: { id: 'p1', wasteAnalytics: { totalWasteCount: 5 } },
    })
    .answers(GetPantryLedgerAnalyticsDocument, {
      pantry: { id: 'p1', ledgerAnalytics: { summary: { additionCount: 10 } } },
    });

/** Every tab's read once, answered or refused. */
const settled = async (server: EdgeServer, nth = 1) => {
  for (const read of READS) await server.answered(read, nth);
};

const loading = (analytics: ReturnType<typeof usePantryAnalytics>) =>
  analytics.usageLoading || analytics.wasteLoading || analytics.ledgerLoading;

const analyticsOver = (server: EdgeServer) =>
  renderHookOnDevice(() => usePantryAnalytics({ pantryId: 'p1' }), {
    link: server.link,
  });

describe('usePantryAnalytics', () => {
  it('loads each tab over the last month, weekly, until its period is read', async () => {
    const server = answering();
    const { result } = analyticsOver(server);

    expect(loading(result.current)).toBe(true);
    await settled(server);

    expect(loading(result.current)).toBe(false);
    expect(result.current.usageData?.totalUsageCount).toBe(42);
    expect(result.current.wasteData?.totalWasteCount).toBe(5);
    expect(result.current.ledgerData?.summary.additionCount).toBe(10);
    expect(server.requestsFor(GetPantryLedgerAnalyticsDocument)).toEqual([
      {
        pantryId: 'p1',
        filter: { dateRangePreset: 'LAST_MONTH', topItemsLimit: 10 },
        granularity: 'WEEKLY',
      },
    ]);
  });

  // A spinner would blank the charts already drawn on every visit to the tab.
  it('shows a period read before at once on the next visit, with no spinner', async () => {
    const server = answering();
    let visited: string | undefined;
    const { result, rerender } = renderHookOnDevice(
      () => ({
        first: usePantryAnalytics({ pantryId: 'p1' }),
        next: usePantryAnalytics({ pantryId: visited }),
      }),
      { link: server.link },
    );
    await settled(server);

    server.holds(GetPantryUsageAnalyticsDocument);
    visited = 'p1';
    rerender(undefined);
    await server.receives(GetPantryUsageAnalyticsDocument, 2);

    expect(result.current.next.usageData?.totalUsageCount).toBe(42);
    expect(loading(result.current.next)).toBe(false);
    await server.release(GetPantryUsageAnalyticsDocument);
  });

  it.each([undefined, '', '   '])(
    'reads nothing without a pantry (%p)',
    pantryId => {
      const server = answering();
      const { result } = renderHookOnDevice(
        () => usePantryAnalytics({ pantryId }),
        { link: server.link },
      );

      expect(loading(result.current)).toBe(false);
      expect(result.current.usageData).toBeNull();
      expect(server.received).toEqual([]);
    },
  );

  it('reports a read that fails online as an error, and leaves the other tabs', async () => {
    const server = answering().fails(
      GetPantryUsageAnalyticsDocument,
      new Error('500'),
    );
    const { result } = analyticsOver(server);
    await settled(server);

    expect(result.current.usageError).toBeDefined();
    expect(result.current.usageOffline).toBe(false);
    expect(result.current.wasteError).toBeUndefined();
    expect(result.current.wasteData).not.toBeNull();
  });

  // Each range is its own cache entry, so offline a new one always misses.
  it('reads a miss while the API is out of reach as offline, for that tab alone', async () => {
    useStore.setState({ apiReachable: false });
    const server = answering().fails(
      GetPantryUsageAnalyticsDocument,
      new Error('offline'),
    );
    const { result } = analyticsOver(server);
    await settled(server);

    expect(result.current.usageOffline).toBe(true);
    expect(result.current.usageError).toBeUndefined();
    expect(result.current.usageData).toBeNull();
    expect(result.current.wasteOffline).toBe(false);
    expect(result.current.wasteData).not.toBeNull();
  });

  it('settles a refresh once every read has, with the failure of one that failed', async () => {
    const server = answering().fails(
      GetPantryUsageAnalyticsDocument,
      new Error('500'),
    );
    const { result } = analyticsOver(server);
    await settled(server);

    await act(async () => {
      await expect(result.current.refetch()).resolves.toEqual({
        error: expect.objectContaining({ message: '500' }),
      });
    });
    expect(server.requestsFor(GetPantryLedgerAnalyticsDocument)).toHaveLength(
      2,
    );
  });
});
