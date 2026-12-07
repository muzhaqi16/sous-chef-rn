/** Reads the user's homes and computes their stats. */

import type { HomeListing } from '#entities/home/domain/home';
import { useHomesRead } from './useHomesRead';

const NO_HOMES: readonly HomeListing[] = [];

export function useHomeQuery() {
  const { homes: held, loading, refetch } = useHomesRead();
  const homes = held ?? NO_HOMES;

  const stats = {
    totalHomes: homes.length,
    totalMembers: homes.reduce((acc, home) => acc + home.memberCount, 0),
    totalPantries: homes.reduce((acc, home) => acc + home.pantries.length, 0),
  };

  return {
    homes,
    remoteDefaultHomeId: homes.find(home => home.isDefault)?.id ?? null,
    loading,
    // A home list with zero homes is still an answer.
    hasResult: held !== undefined,
    stats,
    refetch,
  };
}
