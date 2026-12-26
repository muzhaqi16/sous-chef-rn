import { sameFood, type NamedFood } from '#domain/sameFood';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type {
  DerivedShoppingList,
  LeftOffFood,
} from './deriveShoppingListFromMealPlan';

/** What making a list from a plan decided, for the person to look up. */
export interface MadeList {
  /** The list's lines that ask for the plan's food. */
  readonly lineIds: readonly string[];
  readonly atHome: readonly LeftOffFood[];
  readonly toCheck: readonly LeftOffFood[];
  /** Only the device's exact items were looked for. */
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

/**
 * What the list just made decided, on top of what an earlier one into the same
 * list did, for as long as that one has a line left to buy. `toBuy` is what
 * the list holds now: a line may have joined one that was there.
 */
export function madeListAfter(
  earlier: MadeList | undefined,
  derived: Pick<DerivedShoppingList, 'lines' | 'atHome' | 'toCheck'>,
  isPartlyChecked: boolean,
  toBuy: readonly HeldLine[],
): MadeList {
  const { lines, atHome, toCheck } = derived;
  const lineIds = lines.flatMap(line => {
    const held =
      toBuy.find(({ id }) => id === line.id) ??
      toBuy.find(each => sameFood(each, named(line)));
    return held?.id ?? [];
  });
  const stillToBuy =
    earlier?.lineIds.filter(id => toBuy.some(line => line.id === id)) ?? [];
  if (!earlier || stillToBuy.length === 0) {
    return { lineIds, atHome, toCheck, isPartlyChecked };
  }
  // The plan's food as it stands now is this list-making's to say.
  const decided = [...lines.map(named), ...atHome, ...toCheck];
  const kept = (foods: readonly LeftOffFood[]) =>
    foods.filter(food => !decided.some(each => sameFood(each, food)));
  return {
    lineIds: [...new Set([...stillToBuy, ...lineIds])],
    atHome: [...kept(earlier.atHome), ...atHome],
    toCheck: [...kept(earlier.toCheck), ...toCheck],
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
