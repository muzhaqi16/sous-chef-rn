import { heldReplica } from '#replica/heldReplica';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { useRowFragmentList } from '#replica/useRowFragment';
import { useEffect } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import {
  GetPantryItemSuggestionsDocument,
  type GetPantryItemSuggestionsQuery,
} from '#features/pantry/graphql/pantry.generated';
import { resolveImageUrl } from '#utils/imageUtils';
import { requirePlatform } from '#platform/install';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDataState } from '#hooks/data/useDataState';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { errorService } from '#services/errorService';
import { useToday } from '#hooks/app/useToday';
import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import { expiryFromDays, expiryLabel } from '#domain/expiry';
import { formatQuantityDisplay } from '#utils/formatQuantity';
import { UsePantryItemSuggestions_PantryItemFragmentDoc } from './usePantryItemSuggestions.generated';
import type { SuggestionsHookResult } from '#features/catalog/types';

/**
 * Per-section limit. The sheet shows a small preview of each section that drills
 * into the full list, so this backs the drill-down without a second round-trip.
 */
export const PANTRY_SUGGESTIONS_LIMIT = 20;

type Sections = NonNullable<
  GetPantryItemSuggestionsQuery['pantry']
>['suggestions'];
type SuggestionRow = Sections['popular'][number];
type PantryItemSuggestion = SuggestionRow & { subtitle: string | null };

/** How much a low-stock stack holds, when the row can name its unit. */
const amountLeft = (row: Sections['lowStock'][number], t: Translate) => {
  const { currentQuantity, defaultUnit } = row;
  // On a held-stack row the API's `defaultUnit` is the item's default, which
  // need not be the stack's own unit (`defaultUnitId`).
  if (currentQuantity === null || defaultUnit?.id !== row.defaultUnitId) {
    return null;
  }
  return t('addToPantry.amountLeft', {
    count: currentQuantity,
    amount: formatQuantityDisplay(currentQuantity, defaultUnit),
  });
};

interface UsePantryItemSuggestionsOptions {
  pantryId: string | undefined;
  limit?: number;
  skip?: boolean;
}

export function usePantryItemSuggestions({
  pantryId,
  limit = PANTRY_SUGGESTIONS_LIMIT,
  skip = false,
}: UsePantryItemSuggestionsOptions): SuggestionsHookResult<PantryItemSuggestion> {
  const { t } = useTranslation();
  const today = useToday();
  const skipped = skip || !pantryId;

  // Not skipped offline: `offlineReadLink` serves a cached read and answers a
  // miss with an error, which `useDataState` classifies as offline.
  const { data, loading, error, refetch } = useQuery(
    GetPantryItemSuggestionsDocument,
    skipped ? skipToken : { variables: { pantryId, limit, today } },
  );

  useApolloErrorLogger(GetPantryItemSuggestionsDocument, error);

  // The resolved image URL the rows render, and the context line a section
  // shows in place of the category.
  const toRow = (
    row: SuggestionRow,
    subtitle: string | null = null,
  ): PantryItemSuggestion => ({
    ...row,
    imageUrl: resolveImageUrl(row),
    subtitle,
  });

  const sections = data?.pantry?.suggestions;
  const expiringIds = (sections?.expiringSoon ?? []).flatMap(
    ({ pantryItemId }) => (pantryItemId ? [pantryItemId] : []),
  );
  const onRows = heldReplica() !== null;
  const cachedStacks = useFragmentList({
    fragment: UsePantryItemSuggestions_PantryItemFragmentDoc,
    fragmentName: 'usePantryItemSuggestions_pantryItem',
    from: onRows
      ? []
      : expiringIds.map(id => ({ __typename: 'PantryItem', id })),
  });
  const heldStacks = useRowFragmentList(PANTRY_ITEM_TABLE, {
    fragment: UsePantryItemSuggestions_PantryItemFragmentDoc,
    fragmentName: 'usePantryItemSuggestions_pantryItem',
    ids: onRows ? expiringIds : [],
  });
  const expiringStacks = onRows ? heldStacks : cachedStacks;
  // A stack the device does not hold reads as stated, as a date with no kind does.
  const expiryKinds = new Map(
    expiringStacks.flatMap(stack =>
      stack ? [[stack.id, stack.expiryKind]] : [],
    ),
  );
  const grouped = {
    lowStock: (sections?.lowStock ?? []).map(row =>
      toRow(row, amountLeft(row, t)),
    ),
    expiringSoon: (sections?.expiringSoon ?? []).map(row =>
      toRow(
        row,
        row.daysUntilExpiry === null
          ? null
          : expiryLabel(
              expiryFromDays(
                row.daysUntilExpiry,
                row.pantryItemId ? expiryKinds.get(row.pantryItemId) : null,
              ),
              t,
            ),
      ),
    ),
    recentlyDeleted: (sections?.recentlyDeleted ?? []).map(row => toRow(row)),
    frequentlyAdded: (sections?.frequentlyAdded ?? []).map(row => toRow(row)),
    popular: (sections?.popular ?? []).map(row => toRow(row)),
  };

  // Preload suggestion images into disk cache for instant display. Keyed on the
  // Apollo result, which only changes when the data does — the derived arrays
  // above are rebuilt on every render.
  useEffect(() => {
    if (!sections) return;
    const urls = [
      ...sections.lowStock,
      ...sections.expiringSoon,
      ...sections.recentlyDeleted,
      ...sections.frequentlyAdded,
      ...sections.popular,
    ]
      .map(s => resolveImageUrl(s))
      .filter((url): url is string => !!url);
    if (urls.length > 0) {
      requirePlatform('imagePrefetch').prefetch(urls);
    }
  }, [sections]);

  const state = useDataState({
    loading,
    error,
    hasResult: data !== undefined,
    isEmpty: Object.values(grouped).every(items => items.length === 0),
    skipped,
  });

  return {
    grouped,
    state,
    refetch: () => {
      void refetch().catch(refetchError =>
        errorService.reportError(refetchError, {
          operation: 'usePantryItemSuggestions.refetch',
        }),
      );
    },
  };
}

export type { PantryItemSuggestion };
