import type { Amount } from '#domain/measure';
import type { Unit } from '#entities/unit/domain/unit';
import type { LeftOffFood } from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import { roughly, type HeldFood } from '#features/mealPlan/domain/heldFood';
import type { WhyListed } from '#features/mealPlan/domain/whyListed';
import type { Translate } from '#i18n/types';
import {
  formatQuantityDisplay,
  formatQuantityWithUnit,
} from '#utils/formatQuantity';

interface Wording {
  t: Translate<'mealPlan'>;
  units: ReadonlyMap<string, Unit>;
}

const amountText = ({ quantity, unitId }: Amount, { units }: Wording) => {
  const unit = units.get(unitId);
  // Half a jar reads as a fraction, whatever its unit says of itself.
  return unit?.type === 'COUNT'
    ? formatQuantityWithUnit(quantity, unit)
    : formatQuantityDisplay(quantity, unit);
};

const amountsText = (amounts: readonly Amount[], wording: Wording) =>
  amounts.map(amount => amountText(amount, wording)).join(' + ');

const neededText = (needed: readonly Amount[], wording: Wording) =>
  amountsText(
    needed.map(amount => roughly(amount, wording.units)),
    wording,
  );

/** "1 loaf (about 510 g)", "2.21 lb + 2 pc"; '' when it holds none. */
const heldText = (
  { counted, about, uncounted }: HeldFood,
  wording: Wording,
): string => {
  const held = amountsText(counted, wording);
  const compared = about
    ? wording.t('generateShoppingList.heldAbout', {
        held,
        converted: amountText(about, wording),
      })
    : held;
  return [compared, amountsText(uncounted, wording)]
    .filter(Boolean)
    .join(' + ');
};

/** The note on a list's line for a food the pantry holds some of. */
export const whyListedText = (why: WhyListed, wording: Wording): string =>
  wording.t(`generateShoppingList.why.${why.why}`, {
    held: 'held' in why ? heldText(why.held, wording) : '',
    needed: 'needed' in why ? neededText(why.needed, wording) : '',
  });

/** What is held and needed of a food left off a list; null when neither is known. */
export function leftOffText(
  food: Pick<LeftOffFood, 'held' | 'isConfirmed' | 'needed'>,
  wording: Wording,
): string | null {
  const amounts = heldAndNeededText(food, wording);
  return food.isConfirmed
    ? [amounts, wording.t('generateShoppingList.confirmed')]
        .filter(Boolean)
        .join(' · ')
    : amounts;
}

function heldAndNeededText(
  food: Pick<LeftOffFood, 'held' | 'needed'>,
  wording: Wording,
): string | null {
  const { t } = wording;
  const held = heldText(food.held, wording);
  const needed = neededText(food.needed, wording);
  if (held && needed) {
    return t('generateShoppingList.heldAndNeeded', { held, needed });
  }
  if (held) return t('generateShoppingList.heldOnly', { held });
  return needed ? t('generateShoppingList.neededOnly', { needed }) : null;
}
