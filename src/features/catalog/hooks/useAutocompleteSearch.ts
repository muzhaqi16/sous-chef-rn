import { useState, useEffect } from 'react';
import { useIsApiUnavailable } from '#store/useAppStore';

/** How long a typed term stands before an autocomplete searches for it. */
export const AUTOCOMPLETE_QUIET_MS = 300;

export interface AutocompleteSearchConfig<TItem> {
  /** Trigger the query (lazy query call or setState for skip-based) */
  search: (term: string) => void;
  /** Read current results from Apollo cache / local state */
  getResults: () => TItem[];
  /** The query is in flight */
  loading: boolean;
  /** Extract unique key from item */
  keyExtractor: (item: TItem) => string;
  /** Minimum characters before triggering search. Default: 2 */
  minChars?: number;
  /** Debounce delay in milliseconds. Default: `AUTOCOMPLETE_QUIET_MS` */
  debounceMs?: number;
  /** Whether to check network status. Default: true. False for client-side-only (storage locations) */
  requiresNetwork?: boolean;
  /** Items to show before any search (cached units, suggested brands) */
  fallbackItems?: TItem[];
  /**
   * Whether fallbackItems list below minChars. Default: true; false for a set
   * that is only searched, never offered unasked (the seen-items LRU)
   */
  fallbackBeforeSearch?: boolean;
  /** Client-side filter for fallback items */
  filterFallback?: (term: string, items: TItem[]) => TItem[];
  /** Maximum results to display. Default: 10 */
  maxResults?: number;
  /**
   * Search fallbackItems locally first; only fire API if no local matches.
   * Default: false. Offline, a network picker answers from them regardless.
   */
  localFirst?: boolean;
}

export interface AutocompleteSearchReturn<TItem> {
  /** Ready-to-render items (handles anti-flicker, fallback, slicing) */
  displayItems: TItem[];
  /** Current raw search term */
  searchTerm: string;
  /** No answer for the current term yet: the debounce runs or the query is in flight */
  isLoading: boolean;
  /** Whether search should be triggered (meets min chars and online) */
  shouldSearch: boolean;
  /** Handle search term change (call from onChangeText) */
  handleSearchTermChange: (text: string) => void;
  /** Directly set search term without debounce (e.g., after selection reset) */
  setSearchTerm: (text: string) => void;
  /** Reset search state */
  reset: () => void;
}

export function useAutocompleteSearch<TItem>(
  config: AutocompleteSearchConfig<TItem>,
): AutocompleteSearchReturn<TItem> {
  const {
    search,
    getResults,
    loading,
    minChars = 2,
    debounceMs = AUTOCOMPLETE_QUIET_MS,
    requiresNetwork = true,
    fallbackItems = [],
    fallbackBeforeSearch = true,
    filterFallback,
    maxResults = 10,
    localFirst = false,
  } = config;

  const [searchTerm, setSearchTerm] = useState('');
  const [lastResults, setLastResults] = useState<TItem[]>([]);
  const [lastResultsTerm, setLastResultsTerm] = useState('');
  const [lastFiredTerm, setLastFiredTerm] = useState('');

  const isOffline = useIsApiUnavailable();
  const shouldSearch =
    searchTerm.length >= minChars && (!requiresNetwork || !isOffline);
  const servesLocalFirst = localFirst || (requiresNetwork && isOffline);
  const localMatches =
    servesLocalFirst && filterFallback && searchTerm.length >= minChars
      ? filterFallback(searchTerm, fallbackItems)
      : [];
  const answeredLocally = localMatches.length > 0;

  // Debounced search trigger
  useEffect(() => {
    if (!shouldSearch || answeredLocally) return;
    const timer = setTimeout(() => {
      setLastFiredTerm(searchTerm);
      search(searchTerm);
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [searchTerm, shouldSearch, answeredLocally, search, debounceMs]);

  // Get current results
  const results = getResults();

  const term = searchTerm.toLowerCase();
  const fired = lastFiredTerm.toLowerCase();

  // Staleness guard: API results are relevant only if the current search term
  // is a progressive refinement of (or identical to) the last fired query.
  const apiResultsAreRelevant = lastFiredTerm !== '' && term.startsWith(fired);

  // Whether the results in hand may STAND IN until the current term's query
  // lands: typing on narrows and a backspace widens, so either prefix direction
  // is the same word; only "app" → "ba" makes it a different search. Judged by
  // the term they answered: once "ba" is sent, the last fired term is "ba" too.
  const held = lastResultsTerm.toLowerCase();
  const staleResultsUsable =
    held !== '' && (term.startsWith(held) || held.startsWith(term));

  // The debounce counts too: a picker that heard only of the request would say
  // "none found" before anything was asked.
  const isLoading =
    shouldSearch &&
    !answeredLocally &&
    (loading || searchTerm !== lastFiredTerm);

  // Anti-flicker: track last results using render-time conditional state update
  // (React-recommended pattern for syncing derived state with render values)
  const [prevResults, setPrevResults] = useState(results);
  const [prevLoading, setPrevLoading] = useState(loading);
  if (results !== prevResults || loading !== prevLoading) {
    setPrevResults(results);
    setPrevLoading(loading);
    if (results.length > 0) {
      setLastResults(results);
      setLastResultsTerm(lastFiredTerm);
    } else if (!loading) {
      setLastResults([]);
    }
  }

  // Compute display items
  const displayItems = (() => {
    // If below min chars or no search term, use fallback
    if (searchTerm.length < minChars) {
      if (!fallbackBeforeSearch) return [];
      if (filterFallback && searchTerm.length > 0) {
        return filterFallback(searchTerm, fallbackItems).slice(0, maxResults);
      }
      return fallbackItems.slice(0, maxResults);
    }

    // Local-first: return local matches if available
    if (answeredLocally) return localMatches.slice(0, maxResults);

    // Show current results if available and relevant to current search term
    if (results.length > 0 && apiResultsAreRelevant) {
      return results.slice(0, maxResults);
    }

    // Anti-flicker: hold the last results until the pending query answers.
    if (isLoading && lastResults.length > 0 && staleResultsUsable) {
      return lastResults.slice(0, maxResults);
    }

    return [];
  })();

  const handleSearchTermChange = (text: string) => {
    setSearchTerm(text);
  };

  const reset = () => {
    setSearchTerm('');
    setLastResults([]);
    setLastResultsTerm('');
    setLastFiredTerm('');
  };

  return {
    displayItems,
    searchTerm,
    isLoading,
    shouldSearch,
    handleSearchTermChange,
    setSearchTerm,
    reset,
  };
}
