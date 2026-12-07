import { useEffect, useRef } from 'react';
import { useApolloClient } from '@apollo/client/react';
import {
  GetBrandsDocument,
  GetCategoriesDocument,
} from '#operations/item/item.generated';
import { GetCommonUnitsDocument } from '#operations/item/unit.generated';
import type { Category } from '#domain/category';
import { fromServer } from '#apollo/utils/fromServer';
import {
  keepCachedBrands,
  keepCachedCategories,
  stampReferenceData,
  type ReferenceDataset,
} from '#store/referenceDataAccessors';
import { keepCachedUnits } from '#store/unitCacheAccessors';
import {
  useBrandsFetchedAt,
  useCategoriesFetchedAt,
  useHasInitializedHomeData,
  useIsPantryQueryComplete,
  useIsApiUnavailable,
  useUnitsFetchedAt,
} from '#store/useAppStore';
import { errorService } from '#services/errorService';
import { scheduleIdle } from '#utils/scheduleIdle';

/**
 * Warms reference data into Zustand so autocomplete serves offline matches.
 * Gated on core data (after first paint) and the API, by the home signal
 * rather than the pantry one, so any landing tab warms the caches.
 */
const REFERENCE_DATA_TTL = 24 * 60 * 60 * 1000; // 24h

function isStale(lastFetchedAt: number | null, now: number): boolean {
  return lastFetchedAt === null || now - lastFetchedAt >= REFERENCE_DATA_TTL;
}

/**
 * A failed fetch (`rows === undefined`) leaves the timestamp null so the next
 * online tick retries; an empty answer keeps the held copy and only stamps.
 * `keep` drives the element type (`NoInfer` on `rows`) so an inline
 * `__typename` narrows against the writer's parameter type.
 */
function commitWarm<T>(
  dataset: ReferenceDataset,
  rows: NoInfer<T>[] | undefined,
  keep: (rows: T[]) => void,
): void {
  if (rows === undefined) return;
  if (rows.length > 0) keep(rows);
  else stampReferenceData(dataset);
}

export function useDataPreloading() {
  const isOffline = useIsApiUnavailable();
  // Either signal means core data has loaded; the home signal is app-wide so
  // warming isn't limited to users who open the pantry tab.
  const hasInitializedHomeData = useHasInitializedHomeData();
  const isPantryQueryComplete = useIsPantryQueryComplete();
  const isReady = hasInitializedHomeData || isPantryQueryComplete;

  const lastUnitsFetchedAt = useUnitsFetchedAt();
  const lastCategoriesFetchedAt = useCategoriesFetchedAt();
  const lastBrandsFetchedAt = useBrandsFetchedAt();

  const client = useApolloClient();

  // Guards a dataset from being re-fetched before its timestamp updates.
  const inFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isReady || isOffline) return;

    const now = Date.now();
    const inFlight = inFlightRef.current;

    const warm = (
      key: string,
      lastFetchedAt: number | null,
      run: () => Promise<void>,
    ) => {
      if (inFlight.has(key) || !isStale(lastFetchedAt, now)) return;
      inFlight.add(key);
      scheduleIdle(() => {
        run()
          .catch(error => {
            // A failed warm skips `commitWarm` entirely, which leaves the
            // timestamp null so the next online tick retries — the same
            // outcome `commitWarm(undefined, …)` produced.
            errorService.reportError(error, { operation: `preload ${key}` });
          })
          .finally(() => inFlight.delete(key));
      });
    };

    // `commitWarm` stamps only a server answer (`map` over `undefined` edges
    // yields `undefined`), leaving anything else null to retry next online tick.
    warm('units', lastUnitsFetchedAt, async () => {
      const data = await fromServer(() =>
        client.query({
          query: GetCommonUnitsDocument,
          fetchPolicy: 'network-only',
        }),
      );
      commitWarm('units', data?.units, keepCachedUnits);
    });

    warm('categories', lastCategoriesFetchedAt, async () => {
      const data = await fromServer(() =>
        client.query({
          query: GetCategoriesDocument,
          fetchPolicy: 'network-only',
        }),
      );
      commitWarm(
        'categories',
        data?.categories.edges.map(
          (edge): Category => ({
            id: edge.node.id,
            name: edge.node.name,
            type: edge.node.type,
            icon: edge.node.icon,
          }),
        ),
        keepCachedCategories,
      );
    });

    warm('brands', lastBrandsFetchedAt, async () => {
      const data = await fromServer(() =>
        client.query({ query: GetBrandsDocument, fetchPolicy: 'network-only' }),
      );
      commitWarm(
        'brands',
        data?.brands.edges.map(edge => ({
          id: edge.node.id,
          name: edge.node.name,
        })),
        keepCachedBrands,
      );
    });
  }, [
    isReady,
    isOffline,
    lastUnitsFetchedAt,
    lastCategoriesFetchedAt,
    lastBrandsFetchedAt,
    client,
  ]);
}
