import { useState } from 'react';
import type { SavedRecipeListing } from '#entities/recipe/domain/recipe';
import {
  standingIn,
  type SavedMatchMode,
} from '#features/recipes/domain/pantryMatch';
import { useDataState } from '#hooks/app/useDataState';
import { usePantryVerdicts } from './usePantryVerdicts';

/**
 * Saved Recipes narrowed by what the selected pantry covers. `saves` is the
 * whole library, judged once; `listed` is what the screen's other filters
 * leave of it, narrowed here from the matches already read.
 */
export function useSavedMatching(
  saves: readonly SavedRecipeListing[],
  listed: readonly SavedRecipeListing[],
) {
  const [mode, setMode] = useState<SavedMatchMode | null>(null);
  const [servings, setServings] = useState<number | null>(null);
  const {
    offered,
    pantryName,
    verdictOn,
    answered,
    reading,
    failed,
    readAgain,
  } = usePantryVerdicts(
    'saved',
    saves.map(save => save.recipeId),
    servings,
  );

  const active = offered ? mode : null;
  const standings = active
    ? listed.flatMap(save => {
        const verdict = verdictOn(save.recipeId);
        // An unpublished recipe's save is listed only to be taken off.
        return save.recipe && verdict !== undefined
          ? [{ save, standing: standingIn(active, verdict) }]
          : [];
      })
    : [];
  const shown = active
    ? standings.flatMap(({ save, standing }) =>
        standing === 'fits' ? [save] : [],
      )
    : listed;

  return {
    /** Whether the screen offers the pantry modes. */
    offered,
    mode: active,
    /** Picks a mode, or with null goes back to every saved recipe. */
    pickMode: setMode,
    pantryName,
    servings,
    setServings,
    verdictOn,
    shown,
    reading,
    failed,
    /** How many might fit the mode once the person has checked them. */
    unsureCount: reading
      ? 0
      : standings.filter(({ standing }) => standing === 'unsure').length,
    dataState: useDataState({
      loading: reading,
      error: failed,
      hasResult: answered,
      isEmpty: shown.length === 0,
      skipped: active === null,
    }),
    readAgain,
  };
}
