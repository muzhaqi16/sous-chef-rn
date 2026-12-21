import { useRef, useState } from 'react';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { isApiUnavailable } from '#store/networkAccessors';
import { errorService } from '#services/errorService';
import { isDeadCursorError } from '#apollo/utils/graphqlErrors';
import { isRateLimitError } from '#apollo/utils/rateLimit';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { catalogIngredientNames } from '#domain/catalogRecipes';
import {
  resultKey,
  type RecipeResult,
} from '#features/recipes/domain/discovery';
import {
  sameFilters,
  useRecipeSearchPages,
  useRowFirstFound,
  type FetchedPage,
  type SearchCursor,
  type SearchPage,
} from '#features/recipes/offline/recipeSearchData';
import type { RecipeFilters } from '#features/recipes/utils/recipeFilterOptions';

/** Why a search showed nothing; the caller says it in its own words. */
export type SearchFailure = 'offline' | 'rateLimited' | 'failed';

export type SearchOutcome =
  /** `partial`: the catalog could not be searched, so only held recipes show. */
  | { status: 'shown'; partial: boolean }
  /** Nothing to say: a newer search or a clear replaced it, or no page came. */
  | { status: 'superseded' }
  | { status: 'failed'; failure: SearchFailure };

const SUPERSEDED: SearchOutcome = { status: 'superseded' };

type TextPage = ReturnType<typeof useRecipeSearchPages>['textPage'];

/** What a search asked for, so a pull can ask it again. */
type LastSearch =
  | { kind: 'text'; query: string }
  | { kind: 'ingredients'; names: string[] };

/** The rows shown and where they go on: ONE atom, so a page commits whole. */
interface Results {
  rows: RecipeResult[];
  next: SearchCursor | null;
  resume: SearchCursor | null;
  /** The catalog could not answer the search whole. */
  partial: boolean;
  /** Why the search's first page did not come, the API reached. */
  failure: Exclude<SearchFailure, 'offline'> | null;
}

const NO_RESULTS: Results = {
  rows: [],
  next: null,
  resume: null,
  partial: false,
  failure: null,
};

/**
 * A later page added to what is shown. The API caches the catalog's results a
 * block at a time, so blocks fetched at different times can repeat a hit an
 * earlier page listed.
 */
function withPage(shown: Results, page: SearchPage): Results {
  const listed = new Set(shown.rows.map(resultKey));
  const added = page.results.filter(row => !listed.has(resultKey(row)));
  return {
    rows: [...shown.rows, ...added],
    next: page.next,
    resume: page.resume,
    partial: page.partial,
    failure: null,
  };
}

function failedSearch(
  error: unknown,
): Extract<SearchOutcome, { status: 'failed' }> {
  errorService.reportError(error, { operation: 'Search recipes' });
  // Offline is a state, not a failure: the search surface shows its own
  // offline state rather than "search failed", which the reader cannot act on.
  if (isApiUnavailable()) {
    return { status: 'failed', failure: 'offline' };
  }
  if (isRateLimitError(error)) {
    return { status: 'failed', failure: 'rateLimited' };
  }
  return { status: 'failed', failure: 'failed' };
}

/** The next page of a text search; null after a failure it has reported. */
async function fetchNextPage(
  textPage: TextPage,
  next: SearchCursor,
): Promise<SearchPage | null> {
  const fetched = await textPage(next.query, next.filters, next.after);
  if ('page' in fetched) return fetched.page;
  // Shown results stay on screen; the list just stops growing.
  errorService.reportError(fetched.error, {
    operation: 'searchRecipesLoadMore',
  });
  return null;
}

/**
 * Recipe search through the API: the recipes it holds, best match first, then
 * the catalog's, one cursor for both. The caller presents each search's
 * outcome itself.
 */
export function useRecipeSearch() {
  const { textPage, ingredientPage } = useRecipeSearchPages();
  const filtersIngredients = useFeatureFlag('ingredientSearchFilters');
  // Each search captures it and commits only while it is still current, so a
  // newer search or a clear supersedes one in flight.
  const generationRef = useRef(0);
  const [last, setLast] = useState<LastSearch | null>(null);
  const [loading, setLoading] = useState(false);
  // Drops re-entrant load-mores: onEndReached fires again before a page lands.
  const [loadingMore, setLoadingMore] = useState(false);
  // A changed `next` or `resume` identity tells a page in flight that a new
  // search replaced the state.
  const [results, setResults] = useState<Results>(NO_RESULTS);
  // The last search never reached the API: it runs again once it can.
  const [waitingForApi, setWaitingForApi] = useState(false);

  const supersede = () => {
    generationRef.current += 1;
    const generation = generationRef.current;
    return () => generation === generationRef.current;
  };

  const run = async (
    searched: LastSearch,
    fetchPage: () => Promise<FetchedPage>,
  ): Promise<SearchOutcome> => {
    const isCurrent = supersede();
    setLoading(true);
    setWaitingForApi(false);
    setLast(searched);
    const fetched = await fetchPage();
    // A newer search fired mid-flight: discard this response whole, so it
    // cannot clobber the newer results or the loading flag it now owns.
    if (!isCurrent()) return SUPERSEDED;
    setLoading(false);
    if ('error' in fetched) {
      const outcome = failedSearch(fetched.error);
      const { failure } = outcome;
      if (failure === 'offline') {
        // A text search's rows stand for the screen to narrow by its words;
        // rows other ingredients or filters found are no answer for these.
        setResults(shown =>
          searched.kind === 'text'
            ? { ...shown, next: null, resume: null }
            : NO_RESULTS,
        );
        setWaitingForApi(true);
      } else {
        setResults({ ...NO_RESULTS, failure });
      }
      return outcome;
    }
    const { results: rows, next, resume, partial } = fetched.page;
    setResults({ rows, next, resume, partial, failure: null });
    return { status: 'shown', partial };
  };

  const search = (text: string, filters: RecipeFilters) =>
    run({ kind: 'text', query: text }, () => textPage(text, filters, null));

  // One page, ranked by the ingredients used.
  const searchByIngredients = (
    ingredients: readonly string[],
    filters: RecipeFilters,
  ) => {
    const names = catalogIngredientNames(ingredients);
    return run({ kind: 'ingredients', names }, () =>
      ingredientPage(names, filtersIngredients ? filters : null),
    );
  };

  /** The last search again, under `filters`. */
  const rerun = (filters: RecipeFilters): Promise<SearchOutcome> => {
    if (last === null) return Promise.resolve(SUPERSEDED);
    return last.kind === 'text'
      ? search(last.query, filters)
      : searchByIngredients(last.names, filters);
  };

  const { next } = results;

  const loadMore = async (): Promise<SearchOutcome> => {
    if (!next || loadingMore) return SUPERSEDED;
    const generation = generationRef.current;
    let outcome: SearchOutcome = SUPERSEDED;
    await executeWithLoadingState(async () => {
      const page = await fetchNextPage(textPage, next);
      // A new search or clear mid-flight replaced `next`; this page belongs to
      // the old query.
      if (!page || generation !== generationRef.current) return;
      outcome = { status: 'shown', partial: page.partial };
      setResults(prev => (prev.next === next ? withPage(prev, page) : prev));
    }, setLoadingMore);
    return outcome;
  };

  /**
   * A pull. A text search the catalog could not finish goes on from where it
   * stopped, keeping its rows; any other search, or one whose cursor the API
   * refuses, runs again from its first page.
   */
  const retry = async (filters: RecipeFilters): Promise<SearchOutcome> => {
    const { resume } = results;
    if (!resume || loadingMore || !sameFilters(resume.filters, filters)) {
      return rerun(filters);
    }
    const generation = generationRef.current;
    setLoadingMore(true);
    // Never throws: a failure comes back as `{ error }`.
    const fetched = await textPage(resume.query, resume.filters, resume.after);
    setLoadingMore(false);
    if (generation !== generationRef.current) return SUPERSEDED;
    if ('error' in fetched) {
      // Shown results stay on screen; the pull says why it found no more.
      return isDeadCursorError(fetched.error, resume.after)
        ? rerun(filters)
        : failedSearch(fetched.error);
    }
    const { page } = fetched;
    setResults(prev => (prev.resume === resume ? withPage(prev, page) : prev));
    return { status: 'shown', partial: page.partial };
  };

  const clear = () => {
    supersede();
    setLast(null);
    setResults(NO_RESULTS);
    setWaitingForApi(false);
    // A search cleared mid-flight would otherwise leave loading stuck on.
    setLoading(false);
  };

  return {
    query: last?.kind === 'text' ? last.query : '',
    /** The last search took the filters, so a change to them asks again. */
    filtered:
      last?.kind === 'text' ||
      (last?.kind === 'ingredients' && filtersIngredients),
    partial: results.partial,
    failure: results.failure,
    rows: useRowFirstFound(results.rows),
    performed: last !== null,
    waitingForApi,
    loading,
    loadingMore,
    hasMore: next !== null,
    search,
    searchByIngredients,
    rerun,
    retry,
    loadMore,
    clear,
  };
}
