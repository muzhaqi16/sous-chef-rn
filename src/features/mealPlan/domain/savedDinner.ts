import { toDateKey } from '#domain/dateKey';
import { expiryAlert, isStillUsable, readExpiry } from '#domain/expiry';
import {
  coversFood,
  standsInFor,
} from '#entities/pantryItem/domain/foodStacks';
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
  | 'foodId'
  | 'broaderFoodIds'
  | 'coveredFoodIds'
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
 * A saved recipe as a dinner to choose from, its coverage counted on the
 * device as the server counts a suggestion's, so the two compare.
 */
export function savedDinner(
  // The tags only screen it: what it is checked against comes after.
  { lines, lastCookedAt, diets, intolerances, ...dish }: SavedDish,
  { stacks, lastPlannedOn, today }: SavedDinnerOptions,
): DinnerCandidate {
  const counted = lines.filter(line => !line.isOptional && !line.isBasic);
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
  const used = usable.filter(stack =>
    counted.some(({ item }) => item && standsInFor(stack, item.id)),
  );
  const covered = counted.filter(
    ({ item }) => item && usable.some(stack => coversFood(stack, item.id)),
  );
  return {
    ...dish,
    isSaved: true,
    lastCookedOn: lastCookedAt && toDateKey(new Date(lastCookedAt)),
    lastPlannedOn,
    coverage: counted.length > 0 ? covered.length / counted.length : 0,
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
