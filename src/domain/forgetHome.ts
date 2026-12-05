import type { InMemoryCache } from '@apollo/client';
import { announceHouseholdLeft } from '#apollo/refetchEvents';
import { safeEvict } from '#apollo/utils/cacheUpdaters';
import { dropHome } from './dropHome';

/**
 * Forgets a home the caller left, deleted or was removed from. What it held
 * may have moved or gone, so the app resyncs what it shows. Returns the home
 * selected in its place, or null when the selection stayed.
 */
export function forgetHome(
  cache: InMemoryCache,
  homeId: string,
): string | null {
  // What Apollo still holds of it online, its purchases and invites.
  safeEvict(cache, 'Home', homeId);
  const next = dropHome(homeId);
  announceHouseholdLeft();
  return next;
}
