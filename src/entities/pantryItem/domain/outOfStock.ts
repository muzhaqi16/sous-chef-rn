import { foodNameKey } from '#domain/sameFood';
import { standsInFor, type FoodMatching } from './foodStacks';
import type { PantryItem, PantryItemBatch } from './pantryItem';
import { hasRunOut } from './stockDisplay';

/** What says which food a stack is, and whether any of it is held. */
export type FoodRow = Pick<
  PantryItem,
  'itemId' | 'foodId' | 'coveredFoodIds' | 'name' | 'heldQuantity'
>;

/** By its name too, where no server says which foods are one. */
type Matching = Pick<FoodMatching, 'byName'>;

/**
 * The foods a pantry is out of, each as the first of its stacks in `stacks`:
 * nothing with some left stands in for it, whatever its brand, package or unit.
 */
export function foodsOutIn<S extends FoodRow>(
  stacks: readonly S[],
  { byName }: Matching,
): S[] {
  const held = stacks.filter(stack => !hasRunOut(stack));
  const heldNames = new Set(
    byName ? held.map(({ name }) => foodNameKey(name)) : [],
  );
  const listed = new Set<string>();
  return stacks.filter(stack => {
    if (!hasRunOut(stack)) return false;
    const { itemId, foodId } = stack;
    const name = byName ? foodNameKey(stack.name) : null;
    const isHeld =
      (name !== null && heldNames.has(name)) ||
      held.some(
        other =>
          standsInFor(other, foodId) ||
          (itemId !== '' && standsInFor(other, itemId)),
      );
    const food = [
      foodId,
      ...(itemId ? [itemId] : []),
      ...(name ? [`name:${name}`] : []),
    ];
    if (isHeld || food.some(key => listed.has(key))) return false;
    food.forEach(key => listed.add(key));
    return true;
  });
}

/** When a stack's stock came, and went. */
export interface StockDays {
  /** When it was added, or added again after it had run out. */
  readonly stockedAt: string;
  /** When the last of it went; null while some is left. */
  readonly ranOutAt: string | null;
}

/** A stack a pantry lists, with its days. */
export type ListedStack = PantryItem & StockDays;

/** A stack as its days are read from: `updatedAt` is its last change. */
type DatedStack = Pick<PantryItem, 'createdAt' | 'heldQuantity'> & {
  readonly updatedAt: string;
};

/**
 * A stack's days, from every package it has had. Stock came back with the first
 * package to come once every one before it was used up: opening a case and a
 * count that finds more make packages too, beside one still in use.
 */
export function stockDaysOf(
  stack: DatedStack,
  packages: readonly Pick<PantryItemBatch, 'createdAt' | 'depletedAt'>[],
): StockDays {
  const [first, ...later] = [...packages].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
  let stockedAt = stack.createdAt;
  /** When the last package so far was used up; null while one is in use. */
  let usedUpAt = first?.depletedAt ?? null;
  for (const { createdAt, depletedAt } of later) {
    if (usedUpAt === null) break;
    if (Date.parse(usedUpAt) < Date.parse(createdAt)) stockedAt = createdAt;
    if (!depletedAt || Date.parse(depletedAt) > Date.parse(usedUpAt)) {
      usedUpAt = depletedAt;
    }
  }
  if (hasRunOut(stack)) {
    return { stockedAt, ranOutAt: usedUpAt ?? stack.updatedAt };
  }
  // Stock no package holds yet was added since the last went: the server that
  // makes its package has not answered.
  return { stockedAt: usedUpAt ? stack.updatedAt : stockedAt, ranOutAt: null };
}
