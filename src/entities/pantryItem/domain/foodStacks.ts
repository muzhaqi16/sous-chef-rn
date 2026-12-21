import { compareExpiry } from '#domain/expiry';
import { sameFood } from '#domain/sameFood';
import type { PantryItem } from './pantryItem';

/** What says whether a stack serves a food, and which is drawn first. */
export type FoodStack = Pick<
  PantryItem,
  'id' | 'itemId' | 'name' | 'heldQuantity' | 'expiresOn' | 'createdAt'
>;

/** A food as a recipe asks for it: null where no catalog item is named. */
interface AskedFood {
  readonly itemId: string | null;
  readonly name: string;
}

const byText = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

const NONE: ReadonlySet<string> = new Set();

/**
 * The stacks holding some of a food, one in `opened` first, then the soonest to
 * expire, then the oldest. By its item; `byName` too where there is no account,
 * whose server otherwise says which foods are one.
 */
export const stacksOfFood = <S extends FoodStack>(
  stacks: readonly S[],
  food: AskedFood,
  { byName, opened = NONE }: { byName: boolean; opened?: ReadonlySet<string> },
): S[] =>
  stacks
    .filter(
      stack =>
        stack.heldQuantity > 0 &&
        (byName ? sameFood(stack, food) : stack.itemId === food.itemId),
    )
    .sort(
      (a, b) =>
        Number(opened.has(b.id)) - Number(opened.has(a.id)) ||
        compareExpiry(a.expiresOn, b.expiresOn) ||
        byText(a.createdAt, b.createdAt) ||
        byText(a.id, b.id),
    );
