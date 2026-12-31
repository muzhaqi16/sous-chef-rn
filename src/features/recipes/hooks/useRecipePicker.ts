import { useState } from 'react';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { toastService } from '#services/toastService';
import { useOpenCatalogRecipe } from './useOpenCatalogRecipe';
import {
  MIN_QUERY_LENGTH,
  useRecipeTextSearch,
  type PickerRecipe,
} from './useRecipeTextSearch';
import { useYourRecipes } from './useYourRecipes';

/**
 * The recipes a meal is picked from. Typing narrows the person's own; every
 * other recipe is searched when they ask, since a catalog search can be a
 * metered call under a hard cap.
 */
export function useRecipePicker() {
  const [query, setQuery] = useState('');
  const [searchedFor, setSearchedFor] = useState('');
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const { recipes, dataState, refetch } = useYourRecipes();
  const { results, searching, search, clear, pick } = useRecipeTextSearch();
  const { openCatalogRecipe } = useOpenCatalogRecipe();

  const words = query.trim();
  const noMatch = useNoMatchCopy(words);
  const isSearched = words !== '' && searchedFor === words;

  const yours = useLocalSearch(recipes, query, ['name']);
  // One of theirs the search also finds is listed once: with theirs when its
  // name matches, else with the results, which the API matches by more than
  // the name.
  const yourIds = new Set(yours.map(recipe => recipe.id));
  const others = isSearched
    ? results.filter(
        ({ target }) =>
          !('recipeId' in target) || !yourIds.has(target.recipeId),
      )
    : [];

  /** Searches every recipe for `text`, which a debounced field may not have reported yet. */
  const searchAll = (text = query) => {
    const asked = text.trim();
    if (asked.length < MIN_QUERY_LENGTH) return;
    setQuery(text);
    setSearchedFor(asked);
    search(asked);
  };

  const clearSearch = () => {
    setQuery('');
    setSearchedFor('');
    clear();
  };

  /**
   * Hands a result's recipe id to `onHeld`. A catalog result is opened through
   * the API first; one that cannot be opened says why instead.
   */
  const withRecipeId = async (
    result: PickerRecipe,
    onHeld: (recipeId: string) => void,
  ): Promise<void> => {
    const target = pick(result);
    if ('recipeId' in target) {
      onHeld(target.recipeId);
      return;
    }
    setOpeningKey(result.key);
    const opened = await openCatalogRecipe(target.catalog);
    setOpeningKey(null);
    if (opened.opened) onHeld(opened.recipeId);
    else toastService.error(opened.failure);
  };

  return {
    /** What is typed, trimmed. */
    words,
    setQuery,
    searchAll,
    clearSearch,
    yours,
    yoursState: dataState,
    readYoursAgain: refetch,
    others,
    /** Every recipe can be searched for these words, and has not been. */
    canSearchAll:
      words.length >= MIN_QUERY_LENGTH && !isSearched && !noMatch.heldOnly,
    searchingAll: isSearched && searching,
    noMatch,
    /** The result being opened, by its key. */
    openingKey,
    withRecipeId,
  };
}
