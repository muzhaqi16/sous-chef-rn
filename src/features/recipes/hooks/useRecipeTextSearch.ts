import { useRef, useState } from 'react';
import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import { errorService } from '#services/errorService';
import {
  resultKey,
  type FoundResult,
  type RecipeDiets,
} from '#features/recipes/domain/discovery';
import {
  useRecipeSearchPages,
  useRowFirstFound,
} from '#features/recipes/offline/recipeSearchData';
import { recipeCardBasics } from '#features/recipes/utils/recipeCardText';
import { DEFAULT_FILTERS } from '#features/recipes/utils/recipeFilterOptions';
import type { RecipeTarget } from '#features/recipes/domain/recipeTarget';
import { catalogHintOf } from './useOpenCatalogRecipe';

export const MIN_QUERY_LENGTH = 3;

export type PickerDietTag = 'vegan' | 'vegetarian' | 'glutenFree' | 'dairyFree';

/** A search result as a picker row shows it. */
export interface PickerRecipe {
  key: string;
  title: string;
  subtitle: string;
  imageUrl?: string;
  dietTags: PickerDietTag[];
  /** A held recipe is planned by id; a catalog one is opened through the API first. */
  target: RecipeTarget;
}

function dietTagsOf(diets: RecipeDiets): PickerDietTag[] {
  const tags: PickerDietTag[] = [];
  if (diets.isVegan) tags.push('vegan');
  else if (diets.isVegetarian) tags.push('vegetarian');
  if (diets.isGlutenFree) tags.push('glutenFree');
  if (diets.isDairyFree) tags.push('dairyFree');
  return tags;
}

function pickerRecipeOf(
  result: FoundResult,
  translate: Translate<'recipes'>,
): PickerRecipe {
  const found = result.source === 'recipe' ? result.recipe : result.hit;
  return {
    ...recipeCardBasics(found, translate),
    key: resultKey(result),
    dietTags: dietTagsOf(found),
    target:
      result.source === 'recipe'
        ? { recipeId: result.recipe.id }
        : { catalog: catalogHintOf(result.hit) },
  };
}

/**
 * A first-page recipe search for pickers outside the Recipes tab: a query
 * shorter than three characters clears the results, and a newer query
 * supersedes the one in flight.
 */
export const useRecipeTextSearch = () => {
  const { t } = useTranslation('recipes');
  const { textPage, notePicked } = useRecipeSearchPages();
  const generationRef = useRef(0);
  // Kept as the API returned them: the copy is written below, while rendering,
  // so the rows follow a language change.
  const [found, setFound] = useState<FoundResult[]>([]);
  const [searching, setSearching] = useState(false);

  const clear = () => {
    generationRef.current += 1;
    setFound([]);
    setSearching(false);
  };

  const search = (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      clear();
      return;
    }
    generationRef.current += 1;
    const generation = generationRef.current;
    setSearching(true);
    void textPage(trimmed, DEFAULT_FILTERS, null).then(fetched => {
      if (generation !== generationRef.current) return;
      // A failed search leaves the results empty; the caller's own list still shows.
      if ('error' in fetched) {
        errorService.reportError(fetched.error, {
          operation: 'pickerRecipeSearch',
        });
      }
      setFound('page' in fetched ? fetched.page.results : []);
      setSearching(false);
    });
  };

  const shown = useRowFirstFound(found);

  /**
   * Where a picked result goes. A recipe the API holds is written first, so the
   * meal or template planning it names it before the server answers; the
   * results not picked are never kept.
   */
  const pick = (result: PickerRecipe): RecipeTarget => {
    if ('recipeId' in result.target) notePicked(result.target.recipeId);
    return result.target;
  };

  const results = shown.map(row => pickerRecipeOf(row, t));

  return { results, searching, search, clear, pick };
};
