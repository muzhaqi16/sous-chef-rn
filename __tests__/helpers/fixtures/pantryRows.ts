/**
 * Stacks as the replica holds them, for a suite that counts a pantry on the
 * device. The suite opens the replica (`holdListsInReplica`, or
 * `openReplicaForSeeds`) and holds the pantry (`holdHomes`).
 */
import { StorageState } from '#graphql/generated/schemaTypes';
import { heldReplicaWrites } from '#replica/heldReplica';
import { addDaysToKey } from '#utils/dateUtils';

export interface HeldStock {
  /** Every stack the pantry holds. */
  total: number;
  /** Of them, past their date. */
  expired?: number;
  /** Of them, due within the week; the rest are undated. */
  expiring?: number;
}

/** `pantryId`'s stacks as the feed lands them, dated against `today`. */
export function holdStacks(
  pantryId: string,
  today: string,
  { total, expired = 0, expiring = 0 }: HeldStock,
): void {
  heldReplicaWrites()?.applyServer({
    rows: Array.from({ length: total }, (_, index) => ({
      table: 'pantry_item',
      row: {
        __typename: 'PantryItem',
        id: `${pantryId}-stack-${index}`,
        version: 1,
        pantryId,
        quantity: 1,
        heldQuantity: 1,
        minQuantity: null,
        expiresOn:
          index < expired
            ? addDaysToKey(today, -1)
            : index < expired + expiring
            ? addDaysToKey(today, 2)
            : null,
        expiryKind: null,
        storageState: StorageState.Ambient,
        storageLocation: null,
      },
    })),
  });
}
