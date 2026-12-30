import { daysBetweenKeys, purchaseDay, toDateKey } from '#domain/dateKey';
import { isPastDate } from '#domain/expiry';
import { standsInFor } from '#entities/pantryItem/domain/foodStacks';
import type {
  PantryItem,
  PantryItemBatch,
} from '#entities/pantryItem/domain/pantryItem';

/** How long food nobody touched goes unasked, in days: the API doubts it from there. */
const UNTOUCHED_DAYS = 30;

/** A food just bought. */
export interface BoughtFood {
  readonly itemId: string;
  /** The food that product is, whatever its brand; null until the server says. */
  readonly foodId: string | null;
}

/** The stacks that hold some of a food just bought, whatever its brand. */
export const stacksOfBought = <
  S extends Pick<
    PantryItem,
    'itemId' | 'foodId' | 'broaderFoodIds' | 'heldQuantity'
  >,
>(
  stacks: readonly S[],
  bought: readonly BoughtFood[],
): S[] =>
  stacks.filter(
    stack =>
      stack.heldQuantity > 0 &&
      bought.some(
        ({ itemId, foodId }) =>
          standsInFor(stack, itemId) ||
          (foodId !== null && standsInFor(stack, foodId)),
      ),
  );

type DatedStack = Pick<
  PantryItem,
  'id' | 'expiresOn' | 'expiryKind' | 'lastUsedAt' | 'createdAt'
>;

type Arrival = Pick<
  PantryItemBatch,
  'pantryItemId' | 'purchasedOn' | 'createdAt'
>;

const dayOf = (instant: string): string => toDateKey(new Date(instant));

/** The later of two `LocalDate` keys. */
const later = (a: string, b: string): string => (a > b ? a : b);

/** Why old food may be gone: its date is over, or nobody touched it for long. */
export type OldFoodReason = 'pastDate' | 'untouched';

export interface OldFood<S> {
  readonly stack: S;
  readonly reason: OldFoodReason;
  /** The last day anybody added or used some, as the phone knows it. */
  readonly touchedOn: string;
}

/**
 * The stacks that were there before `boughtOn` and may be gone: past their date
 * first, then the longest untouched. One bought that day or since is not the
 * old one.
 */
export function oldFoodOf<S extends DatedStack>(
  stacks: readonly S[],
  batches: readonly Arrival[],
  { boughtOn, today }: { boughtOn: string; today: string },
): OldFood<S>[] {
  return stacks
    .flatMap((stack): OldFood<S>[] => {
      const arrivals = batches.filter(
        ({ pantryItemId }) => pantryItemId === stack.id,
      );
      const lastBoughtOn = arrivals
        .map(({ purchasedOn, createdAt }) =>
          purchasedOn ? toDateKey(purchaseDay(purchasedOn)) : dayOf(createdAt),
        )
        .reduce(later, dayOf(stack.createdAt));
      if (lastBoughtOn >= boughtOn) return [];

      const touchedOn = arrivals
        .map(({ createdAt }) => dayOf(createdAt))
        .concat(stack.lastUsedAt ? dayOf(stack.lastUsedAt) : [])
        .reduce(later, dayOf(stack.createdAt));
      if (isPastDate(stack, today)) {
        return [{ stack, reason: 'pastDate', touchedOn }];
      }
      return isUntouched(touchedOn, today)
        ? [{ stack, reason: 'untouched', touchedOn }]
        : [];
    })
    .sort(
      (a, b) =>
        Number(a.reason === 'untouched') - Number(b.reason === 'untouched') ||
        a.touchedOn.localeCompare(b.touchedOn) ||
        a.stack.id.localeCompare(b.stack.id),
    );
}

/** Whether nobody has touched food last touched on `day` for long enough to ask. */
export const isUntouched = (day: string, today: string): boolean =>
  daysBetweenKeys(day, today) >= UNTOUCHED_DAYS;
