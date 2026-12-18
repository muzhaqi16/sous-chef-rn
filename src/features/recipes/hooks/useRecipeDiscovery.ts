import { usePantrySuggestions } from './usePantrySuggestions';
import type { DiscoveryDiet } from '#features/recipes/domain/discovery';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import {
  useCatalogDiscovery,
  type CatalogDiscoveryResult,
} from './useCatalogDiscovery';

const noLaterPage = () => undefined;

/**
 * The Recipes tab's discovery. With `pantrySuggestions` on, the server's
 * ranking, which has one page; the catalog discovery that predates it fills in
 * when the server has nothing, and is all there is with the flag off. The
 * server's are for `mealType`, or any meal when null.
 */
export function useRecipeDiscovery(
  diet: DiscoveryDiet | null,
  mealType: MealType | null,
): CatalogDiscoveryResult {
  const server = usePantrySuggestions(true, { mealType });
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
