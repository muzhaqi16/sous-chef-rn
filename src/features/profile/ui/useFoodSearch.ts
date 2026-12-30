import { useState } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import { errorCopy } from '#services/errorService';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { type CatalogNameOf, useCatalogName } from '#hooks/data/useCatalogName';
import { useUnavailableReason } from '#store/useAppStore';
import { resolveImageUrl } from '#utils/imageUtils';
import { useAutocompleteSearch } from '#features/catalog/hooks/useAutocompleteSearch';
import type { CatalogFood } from '#features/profile/domain/catalogFood';
import {
  CommonlyAvoidedFoodsDocument,
  SearchCatalogFoodsDocument,
  type SearchCatalogFoodsQuery,
} from './useFoodSearch.generated';
import {
  type CategoryIndex,
  useCategoryIndex,
} from '#entities/category/categoryData';
import { heldEntry } from '#utils/heldEntry';

/** `searchItemsConnection` refuses a query shorter than this, after trimming. */
const MIN_QUERY_LENGTH = 3;
const PAGE_SIZE = 10;
/** The API caps the admins' list at 50; a sheet shows the first few. */
const SUGGESTION_COUNT = 12;

type FoodNode =
  SearchCatalogFoodsQuery['searchItemsConnection']['edges'][number]['node'];

/** A food as the search lists it, filed under its primary category. */
function foodOf(
  node: FoodNode,
  categories: CategoryIndex,
  nameOf: CatalogNameOf,
): CatalogFood {
  const [first] = node.categories;
  const filing = node.categories.find(entry => entry.isPrimary) ?? first;
  return {
    id: node.id,
    name: nameOf(node),
    category: heldEntry(categories, filing?.category)?.name ?? null,
    photoUrl: resolveImageUrl(node),
  };
}

/**
 * The catalog foods (never products) a picker offers: for a typed term, or with
 * nothing typed, the foods people commonly avoid less those in
 * `suggestedWithout`; none where that is left out.
 */
export function useFoodSearch({
  active,
  suggestedWithout,
}: {
  /** The sheet is open: only then are the suggestions asked for. */
  active: boolean;
  suggestedWithout?: ReadonlySet<string>;
}) {
  const { t } = useTranslation('profile');
  const unavailable = useUnavailableReason();
  const offline = unavailable !== null;
  const categories = useCategoryIndex();
  const nameOf = useCatalogName();
  // The term last searched; only `useAutocompleteSearch` sets it, at 3+ characters.
  const [term, setTerm] = useState('');

  const { data, loading, error, variables } = useQuery(
    SearchCatalogFoodsDocument,
    term !== '' && !offline
      ? { variables: { query: term, first: PAGE_SIZE }, refetchOn: false }
      : skipToken,
  );
  useApolloErrorLogger(SearchCatalogFoodsDocument, error);

  // `skipToken` keeps the last run's answer: it stands only for the term it was asked with.
  const answersTerm = !offline && term !== '' && variables.query === term;
  const results = answersTerm
    ? (data?.searchItemsConnection.edges ?? []).map(edge =>
        foodOf(edge.node, categories, nameOf),
      )
    : [];

  const autocomplete = useAutocompleteSearch<CatalogFood>({
    search: setTerm,
    getResults: () => results,
    loading,
    keyExtractor: food => food.id,
    minChars: MIN_QUERY_LENGTH,
    // The field debounces; the term it reports is searched at once.
    debounceMs: 0,
    maxResults: PAGE_SIZE,
  });

  const { searchTerm } = autocomplete;

  // Asked while the sheet is open, not only while the field is empty, so
  // clearing it shows them again at once.
  const leftOut = active && !offline ? suggestedWithout : undefined;
  const suggested = useQuery(
    CommonlyAvoidedFoodsDocument,
    leftOut
      ? { variables: { first: SUGGESTION_COUNT }, refetchOn: false }
      : skipToken,
  );
  useApolloErrorLogger(CommonlyAvoidedFoodsDocument, suggested.error);
  const suggestions =
    leftOut && searchTerm === ''
      ? (suggested.data?.itemsConnection.edges ?? []).flatMap(({ node }) =>
          leftOut.has(node.id) ? [] : [foodOf(node, categories, nameOf)],
        )
      : [];

  const answered =
    answersTerm && searchTerm === term && !autocomplete.isLoading;

  return {
    foods: autocomplete.displayItems,
    suggestions,
    searchTerm,
    searching: autocomplete.isLoading,
    /** Why no food can be searched for; null when it can. */
    unavailable,
    noMatches: answered && !error && results.length === 0,
    failure:
      answered && error
        ? errorCopy(error, t, t('errors.codes.genericRetry'))
        : null,
    onSearchTermChange: (text: string) => {
      autocomplete.handleSearchTermChange(text.trim());
    },
    reset: () => {
      autocomplete.reset();
      setTerm('');
    },
  };
}
