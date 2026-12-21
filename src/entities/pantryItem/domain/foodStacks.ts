import { sameFood } from '#domain/sameFood';
import { byDrawOrder } from './packages';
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

/** How the phone matches a food to the stacks it holds. */
export interface FoodMatching {
  /** By its name too, where there is no account whose server says which foods are one. */
  readonly byName: boolean;
  /** The stacks with a package opened, which are drawn first. */
  readonly opened: ReadonlySet<string>;
}

/** The stacks holding some of a food, in the order a cook draws them. */
export function stacksOfFood<S extends FoodStack>(
  stacks: readonly S[],
  food: AskedFood,
  { byName, opened }: FoodMatching,
): S[] {
  const drawn = ({ id, expiresOn, createdAt }: S) => ({
    id,
    expiresOn,
    createdAt,
    isOpened: opened.has(id),
  });
  return stacks
    .filter(
      stack =>
        stack.heldQuantity > 0 &&
        (byName ? sameFood(stack, food) : stack.itemId === food.itemId),
    )
    .sort((a, b) => byDrawOrder(drawn(a), drawn(b)));
}
