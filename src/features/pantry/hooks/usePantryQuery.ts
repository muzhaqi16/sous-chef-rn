import { useEffect, useState } from 'react';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import type { StandDownOptions } from '#hooks/apollo/standDownOptions';
import { logger } from '#utils/environment';
import type {
  PantryItemFilters,
  PantryItemOrder,
} from '#graphql/generated/schemaTypes';
import { useIsLoggedOut } from '#hooks/auth/useIsLoggedOut';
import {
  useIsHomeSelectionReady,
  useSetIsPantryQueryComplete,
} from '#store/useAppStore';
import { useToday } from '#hooks/app/useToday';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useRowPantry } from '#features/pantry/offline/useRowPantry';

export type PantryQueryOptions = Pick<StandDownOptions, 'skip'>;

/** One stack as the pantry list shows it. */
export type PantryListItemNode = PantryItem;

/** The pantry screen's read, from the stacks the device holds, filtered and ordered as asked. */
export function usePantryQuery(
  pantryId: string | undefined,
  itemsFilter?: PantryItemFilters | null,
  itemsOrderBy?: PantryItemOrder[] | null,
  options?: PantryQueryOptions,
) {
  const today = useToday();
  const isLoggedOut = useIsLoggedOut();
  const isHomeSelectionReady = useIsHomeSelectionReady();

  // Gated on isHomeSelectionReady so a home's deletion leaves no stale id read.
  const hasValidPantryId =
    !!pantryId?.trim() && !isLoggedOut && isHomeSelectionReady;

  // Startup churn in isHomeSelectionReady flickers hasValidPantryId; once it
  // passes for a pantry the read stays on it until sign-out, so the screen
  // never blanks between frames.
  const [activatedForId, setActivatedForId] = useState<string | null>(null);
  if (hasValidPantryId && pantryId && activatedForId !== pantryId) {
    setActivatedForId(pantryId);
  }
  if (activatedForId && isLoggedOut) {
    setActivatedForId(null);
  }

  const isLatched = activatedForId === pantryId && !!pantryId;
  const shouldSkip =
    (!hasValidPantryId && !isLatched) || options?.skip === true;

  const offline = useIsApiUnavailable();
  const { data, loading, refetch } = useRowPantry({
    pantryId: shouldSkip ? null : pantryId ?? null,
    filters: itemsFilter,
    orderBy: itemsOrderBy,
    today,
    offline,
  });

  const pantryItems = data?.items ?? [];
  const totalCount = pantryItems.length;
  const setIsPantryQueryComplete = useSetIsPantryQueryComplete();

  // Signals useDataPreloading that the pantry read has settled; resets on
  // logout / home switch so the gate re-arms.
  useEffect(() => {
    if (!loading && hasValidPantryId) {
      setIsPantryQueryComplete(true);
    }
    if (!hasValidPantryId) {
      setIsPantryQueryComplete(false);
    }
  }, [loading, hasValidPantryId, setIsPantryQueryComplete]);

  useEffect(() => {
    if (__DEV__) {
      logger.debug(
        `📊 [Pantry] totalCount=${totalCount} items=${pantryItems.length}`,
      );
    }
  }, [totalCount, pantryItems.length]);

  return {
    state: {
      pantryItems,
      pantryStorageLocations: data?.storageLocations ?? [],
      stats: data?.stats ?? null,
      totalCount,
      loading,
      hasResult: data !== undefined,
      // No pantry to ask about yet, so a screen cannot mistake "not asked" for "failed".
      skipped: shouldSkip,
    },
    actions: { refetch },
  };
}
