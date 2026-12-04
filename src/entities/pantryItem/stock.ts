import type { ApolloCache } from '@apollo/client';
import { countFactorOver, inCountedUnit } from './stockDisplay';
import { readRowFragment } from '#replica/useRowFragment';
import { PANTRY_ITEM_TABLE } from './pantryRows.generated';
import {
  InTrackingUnit_EnteredUnitFragmentDoc,
  InTrackingUnit_PantryItemFragmentDoc,
  type InTrackingUnit_EnteredUnitFragment,
} from './stock.generated';

/**
 * An amount entered in `unitId`, in the stack's tracking unit when no
 * conversion is needed: the tracking unit itself, or a dozen of it. Null when
 * only the server can convert it.
 */
export function inTrackingUnit(
  cache: ApolloCache,
  pantryItemId: string,
  amount: number,
  unitId: string | null | undefined,
): number | null {
  // The stack's own row where the replica holds it; the unit is reference data.
  const trackingUnitId = readRowFragment(cache, PANTRY_ITEM_TABLE, {
    fragment: InTrackingUnit_PantryItemFragmentDoc,
    fragmentName: 'inTrackingUnit_pantryItem',
    id: pantryItemId,
  })?.unit.id;
  if (!unitId || unitId === trackingUnitId) return amount;
  const unitCacheId = cache.identify({ __typename: 'Unit', id: unitId });
  const entered = unitCacheId
    ? cache.readFragment<InTrackingUnit_EnteredUnitFragment>({
        id: unitCacheId,
        fragment: InTrackingUnit_EnteredUnitFragmentDoc,
        optimistic: true,
      })
    : null;
  const factor = entered ? countFactorOver(entered, trackingUnitId) : null;
  return factor === null ? null : inCountedUnit(amount, factor);
}
