import { sameFood } from '#domain/sameFood';
import { byDrawOrder } from './packages';
import type { PantryItem } from './pantryItem';

/** What says whether a stack serves a food, and which is drawn first. */
export type FoodStack = Pick<
  PantryItem,
  | 'id'
  | 'itemId'
  | 'foodId'
  | 'broaderFoodIds'
  | 'name'
  | 'heldQuantity'
  | 'expiresOn'
  | 'createdAt'
>;

/** A food as a recipe asks for it: null where no catalog item is named. */
interface AskedFood {
  readonly itemId: string | null;
  readonly name: string;
}

/** How the phone matches a food to the stacks it holds. */
export interface FoodMatching {
  /** By its name too, where there is no account whose server says which foods are one. */
  readonly byName: boolean;
  /** The stacks with a package opened, which are drawn first. */
  readonly opened: ReadonlySet<string>;
}

/**
 * Whether a stack can be used for an item: its own, its food whatever the
 * brand, or a food it is a kind of. Never for one a cook makes from it: a
 * lemon's juice is not measured in lemons.
 */
export const standsInFor = (
  stack: Pick<FoodStack, 'itemId' | 'foodId' | 'broaderFoodIds'>,
  itemId: string,
): boolean =>
  stack.itemId === itemId ||
  stack.foodId === itemId ||
  stack.broaderFoodIds.includes(itemId);

/** Whether a recipe that needs an item can be made with a stack: lemons cover its lemon juice. */
export const coversFood = (
  stack: Pick<PantryItem, 'itemId' | 'coveredFoodIds'>,
  itemId: string,
): boolean => stack.itemId === itemId || stack.coveredFoodIds.includes(itemId);

/** Whether a stack serves a food as a recipe asks for it, held or used up. */
export const servesFood = (
  stack: Pick<FoodStack, 'itemId' | 'foodId' | 'broaderFoodIds' | 'name'>,
  food: AskedFood,
  { byName }: Pick<FoodMatching, 'byName'>,
): boolean =>
  (food.itemId !== null && standsInFor(stack, food.itemId)) ||
  (byName && sameFood(stack, food));

/** The stacks holding some of a food, in the order a cook draws them. */
export function stacksOfFood<S extends FoodStack>(
  stacks: readonly S[],
  food: AskedFood,
  matching: FoodMatching,
): S[] {
  const drawn = ({ id, expiresOn, createdAt }: S) => ({
    id,
    expiresOn,
    createdAt,
    isOpened: matching.opened.has(id),
  });
  return stacks
    .filter(
      stack => stack.heldQuantity > 0 && servesFood(stack, food, matching),
    )
    .sort((a, b) => byDrawOrder(drawn(a), drawn(b)));
}
