import { usePantrySuggestions } from './usePantrySuggestions';
import type { DiscoveryDiet } from '#features/recipes/domain/discovery';
import {
  useCatalogDiscovery,
  type CatalogDiscoveryResult,
} from './useCatalogDiscovery';

const noLaterPage = () => undefined;

/**
 * The Recipes tab's discovery. With `pantrySuggestions` on, the server's
 * ranking, which has one page; the catalog discovery that predates it fills in
 * when the server has nothing, and is all there is with the flag off.
 */
export function useRecipeDiscovery(
  diet: DiscoveryDiet | null,
): CatalogDiscoveryResult {
  const server = usePantrySuggestions(true);
  const catalog = useCatalogDiscovery(diet, {
    enabled: !server || server.unanswered,
  });

  if (!server) return catalog;
  if (server.rows.length > 0) {
    return {
      ...catalog,
      // Ranked with nothing the pantry holds (an empty pantry): ideas to try.
      mode: server.fromPantry ? 'pantry' : 'random',
      rows: server.rows,
      loading: server.loading,
      refreshing: server.refreshing,
      failed: false,
      refresh: server.refresh,
      discoveryHasMore: false,
      loadMoreDiscovery: noLaterPage,
    };
  }
  return {
    ...catalog,
    loading: server.loading || (server.unanswered && catalog.loading),
  };
}
