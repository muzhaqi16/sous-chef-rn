import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import type { RecipeTarget } from '#features/recipes/domain/recipeTarget';
import type { EventProperties } from '#services/telemetry/productEvents';
import { zustandStorage } from '#store/deviceStorage';
import {
  hydrateWhenStarted,
  persistStore,
  storeLoaded,
} from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';
import { openedKey, openedRecipeId } from './openedCatalogRecipes';

/** Where a suggestion was opened, as its events count it. */
export type SuggestedOn = EventProperties<'recipe_suggestion_opened'>;

interface OpenedSuggestion extends SuggestedOn {
  /** The recipe's id, or a catalog recipe's `openedKey` until it has one. */
  key: string;
  openedAt: number;
}

const MAX_KEPT = 100;

/** A recipe is planned up to a week or so ahead; a later cook is its own idea. */
const CREDITED_MS = 14 * 24 * 60 * 60 * 1000;

interface OpenedSuggestionsState {
  /** Oldest first, one for each recipe. */
  opened: readonly OpenedSuggestion[];
}

/**
 * The suggestions opened on this device, so that a later cook counts as one's.
 * @internal Test seam: tests reset it.
 */
export const useOpenedSuggestionsStore = create<OpenedSuggestionsState>()(
  persistStore((): OpenedSuggestionsState => ({ opened: [] }), {
    name: 'sous-chef-opened-suggestions',
    storage: createJSONStorage(() => zustandStorage),
    skipHydration: true,
    version: 1,
  }),
);

hydrateWhenStarted(useOpenedSuggestionsStore);

registerSessionScopedStore('openedSuggestions', () =>
  useOpenedSuggestionsStore.setState({ opened: [] }),
);

export async function recordOpenedSuggestion(
  target: RecipeTarget,
  { surface, filtered }: SuggestedOn,
): Promise<void> {
  const key =
    'recipeId' in target ? target.recipeId : openedKey(target.catalog);
  const openedAt = Date.now();
  await storeLoaded(useOpenedSuggestionsStore);
  useOpenedSuggestionsStore.setState(({ opened }) => ({
    opened: [
      ...opened
        .filter(suggestion => suggestion.key !== key)
        .slice(1 - MAX_KEPT),
      { key, surface, filtered, openedAt },
    ],
  }));
}

/** The suggestion a cooked recipe was opened from, once: a second cook has none. */
export async function takeOpenedSuggestion(
  recipeId: string,
): Promise<SuggestedOn | null> {
  await storeLoaded(useOpenedSuggestionsStore);
  const { opened } = useOpenedSuggestionsStore.getState();
  const recipeIds = await Promise.all(
    opened.map(async ({ key }) => (await openedRecipeId(key)) ?? key),
  );
  const at = recipeIds.lastIndexOf(recipeId);
  const suggestion = opened[at];
  if (!suggestion) return null;
  useOpenedSuggestionsStore.setState(state => ({
    opened: state.opened.filter(({ key }) => key !== suggestion.key),
  }));
  const { surface, filtered, openedAt } = suggestion;
  return Date.now() - openedAt <= CREDITED_MS ? { surface, filtered } : null;
}
