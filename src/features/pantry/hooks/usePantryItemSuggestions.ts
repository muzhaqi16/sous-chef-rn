import { isKeptFrozen } from '#entities/pantryItem/domain/pantryItem';
import { leftAsRead } from '#entities/pantryItem/domain/stockDisplay';
import { usePantryItems } from '#entities/pantryItem/pantryItemData';
import { useEffect } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import {
  GetPantryItemSuggestionsDocument,
  type GetPantryItemSuggestionsQuery,
} from '#features/pantry/graphql/pantry.generated';
import { resolveImageUrl } from '#utils/imageUtils';
import { requirePlatform } from '#platform/install';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDataState } from '#hooks/app/useDataState';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { errorService } from '#services/errorService';
import { useToday } from '#hooks/app/useToday';
import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import { expiryFromDays, expiryLabel } from '#domain/expiry';
import { formatReading } from '#utils/formatQuantity';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import { useNotSuggested } from '#entities/dismissedSuggestion/dismissedSuggestionData';
import { useSuggestionVisit } from '#features/catalog/hooks/useSuggestionVisit';
import type {
  SuggestionActions,
  SuggestionsHookResult,
} from '#features/catalog/types';
import { visibleInAlert, visibleInCatalog } from '#domain/visibleSuggestions';
import { SuggestionSurface } from '#graphql/generated/schemaTypes';
import type { PantryItemSuggestion } from '#features/pantry/domain/suggestions';

/**
 * Per-section limit. The sheet shows a small preview of each section that drills
 * into the full list, so this backs the drill-down without a second round-trip.
 */
export const PANTRY_SUGGESTIONS_LIMIT = 20;

type Sections = NonNullable<
  GetPantryItemSuggestionsQuery['pantry']
>['suggestions'];
/** A row under its own name: an entry's, held or removed, is the household's. */
type SuggestionRow = Sections['recentlyDeleted'][number];

/** How much a low-stock stack holds, when the device holds the unit it names. */
const amountLeft = (
  row: Sections['lowStock'][number],
  units: UnitIndex,
  t: Translate<'pantry'>,
) => {
  const held = row.currentAmount;
  const unit = held && units.get(held.unitId);
  if (!held || !unit) return null;
  const count = leftAsRead(held.value, unit.type);
  const amount = formatReading({ ...unit, value: count });
  return amount && t('addToPantry.amountLeft', { count, amount });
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
}: UsePantryItemSuggestionsOptions): SuggestionsHookResult<PantryItemSuggestion> &
  SuggestionActions {
  const { t } = useTranslation('pantry');
  const today = useToday();
  const units = useUnitIndex();
  const skipped = skip || !pantryId;

  // Not skipped offline: `offlineReadLink` serves a cached read and answers a
  // miss with an error, which `useDataState` classifies as offline.
  const { data, loading, error, refetch } = useQuery(
    GetPantryItemSuggestionsDocument,
    skipped ? skipToken : { variables: { pantryId, first: limit, today } },
  );

  useApolloErrorLogger(GetPantryItemSuggestionsDocument, error);

  const { actedOn, takeOut, putBack, settle } = useSuggestionVisit(loading);
  const leftOut = {
    notSuggested: useNotSuggested(SuggestionSurface.Pantry, pantryId),
    actedOn,
  };

  // The resolved image URL the rows render, and the context line a section
  // shows in place of the category.
  const toRow = (
    row: SuggestionRow,
    subtitle: string | null = null,
  ): PantryItemSuggestion => ({
    id: row.id,
    itemId: row.itemId,
    name: row.name,
    source: row.source,
    categoryName: row.categoryName,
    imageUrl: resolveImageUrl(row),
    defaultUnitId: row.defaultUnitId,
    pantryItemId: row.pantryItemId,
    subtitle,
  });

  const nameOf = useCatalogName();
  const toCatalogRow = (row: Sections['popular'][number]) =>
    toRow({ ...row, name: nameOf(row) });

  const sections = data?.pantry?.suggestions;
  const expiringIds = (sections?.expiringSoon ?? []).flatMap(
    ({ pantryItemId }) => (pantryItemId ? [pantryItemId] : []),
  );
  // A stack the device does not hold reads as stated, as a date with no kind does.
  const expiringStacks = new Map(
    usePantryItems(expiringIds).map(stack => [stack.id, stack]),
  );
  const grouped = {
    lowStock: visibleInAlert(sections?.lowStock ?? [], leftOut).map(row =>
      toRow(row, amountLeft(row, units, t)),
    ),
    expiringSoon: visibleInAlert(sections?.expiringSoon ?? [], leftOut).map(
      row => {
        const stack = row.pantryItemId
          ? expiringStacks.get(row.pantryItemId)
          : null;
        return toRow(
          row,
          row.daysUntilExpiry === null
            ? null
            : expiryLabel(
                expiryFromDays(
                  row.daysUntilExpiry,
                  stack?.expiryKind,
                  !!stack && isKeptFrozen(stack),
                ),
                t,
              ),
        );
      },
    ),
    recentlyDeleted: visibleInCatalog(
      sections?.recentlyDeleted ?? [],
      leftOut,
    ).map(row => toRow(row)),
    frequentlyAdded: visibleInCatalog(
      sections?.frequentlyAdded ?? [],
      leftOut,
    ).map(toCatalogRow),
    popular: visibleInCatalog(sections?.popular ?? [], leftOut).map(
      toCatalogRow,
    ),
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
    takeOut,
    putBack,
    settle,
    refetch: () => {
      void refetch().catch(refetchError =>
        errorService.reportError(refetchError, {
          operation: 'usePantryItemSuggestions.refetch',
        }),
      );
    },
  };
}
