/** Reads the user's homes and computes their stats. */

import { useState } from 'react';
import { usePreservedNodes } from '#hooks/apollo/usePreservedConnection';
import { getConnectionTotalCount } from '#utils/connectionUtils';
import { useHomesRead } from './useHomesRead';

/**
 * Returns connection-shape nodes, so a consumer wanting a flat pantry array
 * calls `extractNodes(home.pantriesConnection)` itself.
 */
export function useHomeQuery() {
  const { data, loading, refetch } = useHomesRead();

  // Each node carries `id` + `isDefault` directly.
  const homes = usePreservedNodes(data?.me?.homesConnection, 'GetHomes');

  // Derive default home from isDefault field (no separate query needed)
  const remoteDefaultHomeId = homes.find(h => h.isDefault)?.id ?? null;

  // Track the last known pantries count to avoid flickering to 0 during refetch
  const [lastKnownPantriesCount, setLastKnownPantriesCount] =
    useState<number>(0);

  // Use totalCount from each home's connections.
  const totalPantries = (() => {
    const sum = homes.reduce(
      (acc, home) => acc + getConnectionTotalCount(home.pantriesConnection),
      0,
    );
    // Genuine empty state: no homes means no pantries. Without this guard the
    // anti-flicker fallback below would keep showing the stale last-known
    // count after the user deletes their last home.
    if (homes.length === 0) {
      if (lastKnownPantriesCount !== 0) setLastKnownPantriesCount(0);
      return 0;
    }
    if (sum > 0 && sum !== lastKnownPantriesCount) {
      setLastKnownPantriesCount(sum);
      return sum;
    }
    // Anti-flicker: homes are loaded but per-home pantriesConnection counts
    // are transiently 0 during refetch — fall back to the last known count.
    return sum > 0 ? sum : lastKnownPantriesCount;
  })();

  const stats = {
    totalHomes: homes.length,
    totalMembers: homes.reduce(
      (acc, home) => acc + getConnectionTotalCount(home.membersConnection),
      0,
    ),
    totalPantries,
  };

  const memoizedRefetch = async () => {
    await refetch();
  };

  return {
    homes,
    remoteDefaultHomeId,
    loading,
    // A home list with zero homes is still an answer.
    hasResult: data?.me?.homesConnection != null || homes.length > 0,
    stats,
    refetch: memoizedRefetch,
  };
}
