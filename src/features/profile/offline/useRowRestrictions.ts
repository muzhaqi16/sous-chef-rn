import { asc } from 'drizzle-orm';
import {
  DIETARY_RESTRICTION_TABLE,
  dietaryRestrictionRows,
  type DietaryRestrictionRow,
} from '#entities/user/accountRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';

const NO_RESTRICTIONS: DietaryRestrictionRow[] = [];

const readRestrictions = (store: RowStore): DietaryRestrictionRow[] =>
  rowDb(store)
    .select()
    .from(dietaryRestrictionRows)
    .orderBy(
      asc(dietaryRestrictionRows.createdAt),
      asc(dietaryRestrictionRows.id),
    )
    .all();

/** The signed-in person's own restrictions, oldest first, live. */
export const useOwnRestrictions = (): DietaryRestrictionRow[] =>
  useTableRead(
    heldReplica(),
    DIETARY_RESTRICTION_TABLE.name,
    'own-restrictions',
    readRestrictions,
    NO_RESTRICTIONS,
  );
