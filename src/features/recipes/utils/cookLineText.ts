import {
  readingOf,
  type Amount,
  type Measure,
  type ReadingSystem,
} from '#domain/measure';
import {
  insideAtShare,
  purchasesOf,
} from '#entities/pantryItem/domain/packages';
import type {
  PantryItemBatch,
  StackWithUnit,
} from '#entities/pantryItem/domain/pantryItem';
import { leftAsRead } from '#entities/pantryItem/domain/stockDisplay';
import { stockLeft } from '#entities/pantryItem/domain/stockLeft';
import type { UnitIndex } from '#entities/unit/unitData';
import {
  allLeftTaken,
  drawsOf,
  insideUsed,
  type CookLine,
} from '#features/recipes/domain/cookReview';
import type { Translate } from '#i18n/types';
import {
  formatQuantityDisplay,
  formatQuantityForDisplay,
  formatQuantityWithUnit,
  formatReading,
  resolveQuantityNotation,
  unitLabel,
} from '#utils/formatQuantity';

interface Shown {
  units: UnitIndex;
  system: ReadingSystem;
  /** `useEstimateWords`: "about 21 g", or null where it is hardly any. */
  aboutWords: (amount: Amount, inside: Measure | null) => string | null;
}

/** What the line takes, in one sentence: the cook does what this says. */
export const takenOf = (
  line: CookLine,
  t: Translate<'recipes'>,
  { units, system, aboutWords }: Shown,
): string => {
  const worded = ({ quantity, unitId }: Amount) => {
    const unit = units.get(unitId);
    // Half a jar reads as a fraction, whatever its unit says of itself.
    return unit?.type === 'COUNT'
      ? formatQuantityWithUnit(quantity, unit)
      : formatQuantityDisplay(quantity, unit);
  };
  // A part of a package reads as the pantry's rows do: 3/4 jar, not 0.906.
  const asLeft = ({ quantity, unitId }: Amount) =>
    worded({
      quantity: leftAsRead(quantity, units.get(unitId)?.type),
      unitId,
    });
  const { ingredient, needed, option, amount, substitute } = line;
  if (substitute) {
    // The parts drawn: one the pantry holds none of is not.
    const swap = substitute.parts.map(({ text }) => text).join(', ');
    return t('cookSheet.takesInstead', { swap });
  }
  const takes = drawsOf(line).length > 0;
  if (takes && option && amount) {
    const { name } = option.stack;
    const left = allLeftTaken(line);
    if (left) {
      return t('cookSheet.takesAllLeft', { name, amount: asLeft(left) });
    }
    const inside = insideUsed(line, units);
    if (line.isEstimated && needed) {
      const about = aboutWords(amount, inside);
      return about
        ? t('cookSheet.takesAbout', { name, amount: worded(needed), about })
        : t('cookSheet.takesLittle', { name, amount: worded(needed) });
    }
    const insideText = inside && formatReading(readingOf(inside, system));
    const taken =
      amount.unitId === needed?.unitId ? worded(amount) : asLeft(amount);
    return insideText
      ? t('cookSheet.takesInside', { name, amount: taken, inside: insideText })
      : t('cookSheet.takes', { name, amount: taken });
  }
  const isAsked = line.place === 'look' || line.isIncluded;
  if (needed && isAsked && !option) {
    return t('cookSheet.notInPantry', { amount: worded(needed) });
  }
  if (needed && isAsked && option && !option.held) {
    return t('cookSheet.howMuch', {
      name: option.stack.name,
      amount: worded(needed),
    });
  }
  return t(
    ingredient.isOptional
      ? 'cookSheet.optionalNotTaken'
      : 'cookSheet.takesNothing',
  );
};

/** What a stack holds once `taken` of its `all` goes: "Remaining: 3/4 jar". */
export const remainingAfter = (
  stack: StackWithUnit,
  {
    taken,
    all,
    purchases,
  }: {
    taken: number;
    all: number;
    purchases: readonly PantryItemBatch[];
  },
  t: Translate<'recipes'>,
): string => {
  const share = Math.max(0, 1 - taken / all);
  const inside = insideAtShare(stack, share, purchasesOf(stack, purchases));
  const left = stockLeft(stack, inside);
  const notation = resolveQuantityNotation(left.isDisplayedAsFraction);
  return t('amountInput.remainingAfter', {
    amount: formatQuantityForDisplay(left.quantity, { notation }),
    unit: unitLabel(left.unit, { quantity: left.quantity, notation }),
  });
};
