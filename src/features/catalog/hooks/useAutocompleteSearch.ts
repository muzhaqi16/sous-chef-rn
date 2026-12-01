import { useState, useRef, useEffect } from 'react';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';

export interface AutocompleteSearchConfig<TItem> {
  /** Trigger the query (lazy query call or setState for skip-based) */
  search: (term: string) => void;
  /** Read current results from Apollo cache / local state */
  getResults: () => TItem[];
  /** Query loading state */
  loading: boolean;
  /** Extract unique key from item */
  keyExtractor: (item: TItem) => string;
  /** Minimum characters before triggering search. Default: 2 */
  minChars?: number;
  /** Debounce delay in milliseconds. Default: 300 */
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
  /** Whether search is loading */
  isLoading: boolean;
  /** Whether search should be triggered (meets min chars and online) */
  shouldSearch: boolean;
  /** No answer for the current term yet: the debounce runs or the query is in flight */
  searchPending: boolean;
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
    debounceMs = 300,
    requiresNetwork = true,
    fallbackItems = [],
    fallbackBeforeSearch = true,
    filterFallback,
    maxResults = 10,
    localFirst = false,
  } = config;

  const [searchTerm, setSearchTerm] = useState('');
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [lastResults, setLastResults] = useState<TItem[]>([]);
  const [lastResultsTerm, setLastResultsTerm] = useState('');
  const [lastFiredTerm, setLastFiredTerm] = useState('');

  const isOffline = useIsApiUnavailable();
  const shouldSearch =
    searchTerm.length >= minChars && (!requiresNetwork || !isOffline);
  const servesLocalFirst = localFirst || (requiresNetwork && isOffline);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Debounced search trigger
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (shouldSearch) {
      // Local-first: check fallbackItems before firing the API
      if (servesLocalFirst && filterFallback) {
        const matches = filterFallback(searchTerm, fallbackItems);
        if (matches.length > 0) {
          return;
        }
      }

      debounceTimerRef.current = setTimeout(() => {
        setLastFiredTerm(searchTerm);
        search(searchTerm);
      }, debounceMs);
    }

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [
    searchTerm,
    shouldSearch,
    search,
    debounceMs,
    servesLocalFirst,
    filterFallback,
    fallbackItems,
  ]);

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

  // No answer for the current term yet: the debounce is still running, or the
  // request is in flight. Blanking the list through that window is what makes
  // suggestions collapse and reappear on every keystroke.
  const searchPending =
    shouldSearch && (loading || searchTerm !== lastFiredTerm);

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
    if (servesLocalFirst && filterFallback) {
      const localMatches = filterFallback(searchTerm, fallbackItems);
      if (localMatches.length > 0) {
        return localMatches.slice(0, maxResults);
      }
    }

    // Show current results if available and relevant to current search term
    if (results.length > 0 && apiResultsAreRelevant) {
      return results.slice(0, maxResults);
    }

    // Anti-flicker: hold the last results until the pending query answers.
    if (searchPending && lastResults.length > 0 && staleResultsUsable) {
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
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  return {
    displayItems,
    searchTerm,
    isLoading: loading,
    shouldSearch,
    searchPending,
    handleSearchTermChange,
    setSearchTerm,
    reset,
  };
}
