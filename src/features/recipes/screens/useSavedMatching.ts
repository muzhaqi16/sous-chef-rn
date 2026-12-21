import { useState } from 'react';
import type { SavedRecipeListing } from '#entities/recipe/domain/recipe';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import {
  standingIn,
  type SavedMatchMode,
  type SavedVerdict,
} from '#features/recipes/domain/savedMatch';
import { useSavedRecipeMatches } from '#features/recipes/offline/savedRecipeMatches';
import { useDataState } from '#hooks/app/useDataState';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/**
 * Saved Recipes narrowed by what the selected pantry covers. `saves` is the
 * whole library, judged once; `listed` is what the screen's other filters
 * leave of it, narrowed here from the matches already read.
 */
export function useSavedMatching(
  saves: readonly SavedRecipeListing[],
  listed: readonly SavedRecipeListing[],
) {
  const enabled = useFeatureFlag('savedRecipeMatching');
  const { pantry } = useCurrentPantry();
  const [mode, setMode] = useState<SavedMatchMode | null>(null);
  const [servings, setServings] = useState<number | null>(null);
  // Once asked for, the matches stay: All then shows why one was left out.
  const [wanted, setWanted] = useState(false);

  const offered = enabled && pantry !== null && saves.length > 0;
  const {
    active: judged,
    matches,
    reading,
    failed,
    readAgain,
  } = useSavedRecipeMatches(
    offered && wanted ? { pantryId: pantry.id, servings } : null,
    saves.map(save => save.recipeId),
  );

  const active = offered ? mode : null;
  const answered = judged && !reading && !failed;
  const verdictOn = (save: SavedRecipeListing): SavedVerdict | undefined => {
    const match = matches.get(save.recipeId);
    return match === undefined && answered ? 'leftOut' : match;
  };
  const standings = active
    ? listed.flatMap(save => {
        const verdict = verdictOn(save);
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
    pickMode: (next: SavedMatchMode | null) => {
      setMode(next);
      if (next) setWanted(true);
    },
    /** The cards say what the pantry covers, under All too. */
    judged,
    pantryName: pantry?.name ?? '',
    servings,
    setServings,
    /** What a save's card says of the pantry; undefined until it is answered. */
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
