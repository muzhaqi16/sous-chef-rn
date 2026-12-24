import { toDateKey } from '#domain/dateKey';
import { expiryAlert, isStillUsable, readExpiry } from '#domain/expiry';
import {
  isKeptFrozen,
  type PantryItem,
} from '#entities/pantryItem/domain/pantryItem';
import type { SavedDish } from '#entities/recipe/domain/recipe';
import type { DinnerCandidate } from './dinnerCandidate';
import { mainKindIdOf } from './mainIngredient';

/** The held food a dinner may use, as the pantry's rows state it. */
export type DinnerStack = Pick<
  PantryItem,
  | 'itemId'
  | 'name'
  | 'heldQuantity'
  | 'expiresOn'
  | 'expiryKind'
  | 'storageState'
  | 'storageLocationType'
  | 'itemStorageState'
  | 'wasPastDateWhenFrozen'
>;

/** Food this close to its date is worth cooking first, as the server counts it. */
const USE_WITHIN_DAYS = 3;

interface SavedDinnerOptions {
  readonly stacks: readonly DinnerStack[];
  /** The last day it is on a plan, past or still to come. */
  readonly lastPlannedOn: string | null;
  readonly today: string;
}

/**
 * A saved recipe as a dinner to choose from. The pantry is matched by the very
 * items its lines name, so it works offline.
 */
export function savedDinner(
  // The tags only screen it: what it is checked against comes after.
  { lines, lastCookedAt, diets, intolerances, ...dish }: SavedDish,
  { stacks, lastPlannedOn, today }: SavedDinnerOptions,
): DinnerCandidate {
  const required = lines.filter(line => !line.isOptional);
  const usable = stacks.flatMap(stack => {
    const expiry = readExpiry(
      stack.expiresOn,
      stack.expiryKind,
      today,
      isKeptFrozen(stack),
    );
    return stack.heldQuantity > 0 && isStillUsable(expiry)
      ? [{ ...stack, expiry }]
      : [];
  });
  const itemIds = new Set(required.flatMap(({ item }) => item?.id ?? []));
  const used = usable.filter(stack => itemIds.has(stack.itemId));
  const heldIds = new Set(used.map(stack => stack.itemId));
  const covered = required.filter(({ item }) => item && heldIds.has(item.id));
  return {
    ...dish,
    isSaved: true,
    lastCookedOn: lastCookedAt && toDateKey(new Date(lastCookedAt)),
    lastPlannedOn,
    coverage: required.length > 0 ? covered.length / required.length : 0,
    expiringItemNames: [
      ...new Set(
        used
          .filter(
            ({ expiry }) =>
              expiry !== null &&
              expiryAlert(expiry) === 'warning' &&
              expiry.days <= USE_WITHIN_DAYS,
          )
          .map(stack => stack.name),
      ),
    ],
    mainKindId: mainKindIdOf(lines),
  };
}
