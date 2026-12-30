import { sameFood, type NamedFood } from '#domain/sameFood';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type {
  DerivedShoppingList,
  FoodInDoubt,
  LeftOffFood,
  LineInDoubt,
} from './deriveShoppingListFromMealPlan';

/** A line in doubt, as the list holds it. */
interface ListedInDoubt extends LineInDoubt {
  /** It joined a line that was there: somebody else asked for part of it. */
  readonly isShared: boolean;
}

/** A listed food a check may find at home. */
export interface FoodToConfirm extends FoodInDoubt {
  readonly lines: readonly ListedInDoubt[];
}

/** What making a list from a plan decided, for the person to look up. */
export interface MadeList {
  /** The list's lines that ask for the plan's food. */
  readonly lineIds: readonly string[];
  readonly atHome: readonly LeftOffFood[];
  readonly toCheck: readonly LeftOffFood[];
  /** The pantry it was made against; null where it was not looked in. */
  readonly pantryId: string | null;
  /** What a check of that pantry may take off it, the soonest needed first. */
  readonly inDoubt: readonly FoodToConfirm[];
  /** The person has seen the offer to check it, since the list was last made. */
  readonly isCheckOffered: boolean;
  /** The device matched the pantry itself, so it may have missed some. */
  readonly isPartlyChecked: boolean;
}

/** The foods a made list leaves off, by why. */
export type LeftOffGroup = 'atHome' | 'toCheck';

/** A line of the list the food went to, as the device holds it. */
type HeldLine = NamedFood & { readonly id: string };

const named = ({ itemId, name }: NewListLine): NamedFood => ({
  itemId: itemId ?? null,
  name,
});

/** The first day a meal needs the food. */
const neededFrom = ({ needs }: FoodToConfirm): string =>
  needs[0]?.plannedOn ?? '';

const soonestFirst = (foods: readonly FoodToConfirm[]): FoodToConfirm[] =>
  [...foods].sort((a, b) => neededFrom(a).localeCompare(neededFrom(b)));

/**
 * What the list just made decided, on top of what an earlier one into the same
 * list did, for as long as that one has a line left to buy. `toBuy` is what
 * the list holds now: a line may have joined one that was there.
 */
export function madeListAfter(
  earlier: MadeList | undefined,
  derived: Pick<
    DerivedShoppingList,
    'atHome' | 'inDoubt' | 'lines' | 'toCheck'
  >,
  { pantryId, isPartlyChecked }: Pick<MadeList, 'isPartlyChecked' | 'pantryId'>,
  toBuy: readonly HeldLine[],
): MadeList {
  const { lines, atHome, toCheck } = derived;
  const heldIdOf = (id: string, food: NamedFood): string | undefined =>
    (
      toBuy.find(line => line.id === id) ??
      toBuy.find(line => sameFood(line, food))
    )?.id;
  const lineIds = lines.flatMap(line => heldIdOf(line.id, named(line)) ?? []);
  const inDoubt = derived.inDoubt.map(food => ({
    ...food,
    lines: food.lines.flatMap(line => {
      const id = heldIdOf(line.id, food);
      return id ? [{ ...line, id, isShared: id !== line.id }] : [];
    }),
  }));
  const stillToBuy =
    earlier?.lineIds.filter(id => toBuy.some(line => line.id === id)) ?? [];
  const isCheckOffered = false;
  if (!earlier || stillToBuy.length === 0) {
    return {
      lineIds,
      atHome,
      toCheck,
      pantryId,
      inDoubt,
      isCheckOffered,
      isPartlyChecked,
    };
  }
  // The plan's food as it stands now is this list-making's to say.
  const decided = [...lines.map(named), ...atHome, ...toCheck];
  const kept = <Food extends NamedFood>(foods: readonly Food[]) =>
    foods.filter(food => !decided.some(each => sameFood(each, food)));
  // Another pantry's stock is not this one's to confirm; with none looked in,
  // what the earlier one doubted still stands.
  const doubtedBefore =
    pantryId === null || earlier.pantryId === pantryId ? earlier.inDoubt : [];
  return {
    lineIds: [...new Set([...stillToBuy, ...lineIds])],
    atHome: [...kept(earlier.atHome), ...atHome],
    toCheck: [...kept(earlier.toCheck), ...toCheck],
    pantryId: pantryId ?? earlier.pantryId,
    inDoubt: soonestFirst([...kept(doubtedBefore), ...inDoubt]),
    isCheckOffered,
    isPartlyChecked: isPartlyChecked || earlier.isPartlyChecked,
  };
}

/** The list once `food` is on it after all, as the lines `lineIds`. */
export const withFoodListed = (
  made: MadeList,
  food: LeftOffFood,
  lineIds: readonly string[],
): MadeList => {
  const others = (foods: readonly LeftOffFood[]) =>
    foods.filter(each => !sameFood(each, food));
  return {
    ...made,
    lineIds: [...made.lineIds, ...lineIds],
    atHome: others(made.atHome),
    toCheck: others(made.toCheck),
  };
};

/** The list with `food` left off again, as when its add is refused. */
export const withFoodLeftOff = (
  made: MadeList,
  food: LeftOffFood,
  group: LeftOffGroup,
): MadeList => ({ ...made, [group]: [...made[group], food] });

/** The list once the person put away the check of `foods`: it asks no more. */
export const withFoodPutAway = (
  made: MadeList,
  foods: readonly FoodToConfirm[],
): MadeList => ({
  ...made,
  inDoubt: made.inDoubt.filter(
    food => !foods.some(each => sameFood(each, food)),
  ),
});

/** Food a check found at home, and the line that comes off for it. */
export interface FoodFound {
  readonly lineId: string;
  readonly food: LeftOffFood;
}

/** The list once a check took `off` from it and left `inDoubt` to ask about. */
export const withFoodFound = (
  made: MadeList,
  off: readonly FoodFound[],
  inDoubt: readonly FoodToConfirm[],
): MadeList => ({
  ...made,
  lineIds: made.lineIds.filter(id => !off.some(({ lineId }) => lineId === id)),
  atHome: [...made.atHome, ...off.map(({ food }) => food)],
  inDoubt,
});

/** The list with `off` on it after all, as when taking it off is refused. */
export const withFoodStillListed = (
  made: MadeList,
  off: readonly FoodFound[],
  before: readonly FoodToConfirm[],
): MadeList => {
  const isOff = (food: NamedFood) =>
    off.some(found => sameFood(found.food, food));
  return {
    ...made,
    lineIds: [...made.lineIds, ...off.map(({ lineId }) => lineId)],
    atHome: made.atHome.filter(food => !isOff(food)),
    inDoubt: soonestFirst([...made.inDoubt, ...before.filter(isOff)]),
  };
};
