import { foodNameKey } from '#domain/sameFood';
import { standsInFor, type FoodMatching } from './foodStacks';
import type { PantryItem, PantryItemBatch } from './pantryItem';
import { hasRunOut } from './stockDisplay';

/** What says which food a stack is, and whether any of it is held. */
export type FoodRow = Pick<
  PantryItem,
  'itemId' | 'foodId' | 'broaderFoodIds' | 'name' | 'heldQuantity'
>;

/** By its name too, where no server says which foods are one. */
type Matching = Pick<FoodMatching, 'byName'>;

/** What a stack's food goes by: two stacks sharing one are of one food. */
const foodKeysOf = (
  { foodId, itemId, name }: FoodRow,
  { byName }: Matching,
): string[] => [
  foodId,
  ...(itemId ? [itemId] : []),
  ...(byName ? [`name:${foodNameKey(name)}`] : []),
];

/**
 * The foods a pantry is out of, each with all its stacks, in the order of
 * `stacks`: nothing with some left stands in for one, whatever its brand,
 * package or unit.
 */
export function foodsOutIn<S extends FoodRow>(
  stacks: readonly S[],
  matching: Matching,
): S[][] {
  const held = stacks.filter(stack => !hasRunOut(stack));
  const heldNames = new Set(
    matching.byName ? held.map(({ name }) => foodNameKey(name)) : [],
  );
  const isHeld = ({ itemId, foodId, name }: S) =>
    heldNames.has(foodNameKey(name)) ||
    held.some(
      other =>
        standsInFor(other, foodId) ||
        (itemId !== '' && standsInFor(other, itemId)),
    );
  const out = stacks.filter(stack => hasRunOut(stack) && !isHeld(stack));

  // A key leads to the one its food is filed under, so a stack that shares one
  // key with each of two others makes the three one food, in any order.
  const filedUnder = new Map<string, string>();
  const fileOf = (key: string): string => {
    const next = filedUnder.get(key);
    return next === undefined ? key : fileOf(next);
  };
  for (const stack of out) {
    const file = fileOf(stack.foodId);
    for (const other of foodKeysOf(stack, matching).map(fileOf)) {
      if (other !== file) filedUnder.set(other, file);
    }
  }
  const foods = new Map<string, S[]>();
  for (const stack of out) {
    const file = fileOf(stack.foodId);
    const food = foods.get(file);
    if (food) food.push(stack);
    else foods.set(file, [stack]);
  }
  return [...foods.values()];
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

/**
 * A stack as its days are read from: `updatedAt` is its last change, which with
 * a write of this phone's waiting is when it last ran out or came back.
 */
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
