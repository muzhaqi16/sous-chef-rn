import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import { AppPressable } from '#components/atoms/AppPressable';
import { BaseSwitch } from '#components/atoms/BaseSwitch';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { AmountInput } from '#components/molecules/AmountInput';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { readingOf, type Amount, type ReadingSystem } from '#domain/measure';
import { takesParts } from '#domain/partLevels';
import {
  deductionLevelOf,
  takenFromStack,
} from '#entities/pantryItem/domain/deductionLevel';
import {
  withItsUnit,
  type PantryItem,
} from '#entities/pantryItem/domain/pantryItem';
import {
  insideAtShare,
  purchasesOf,
} from '#entities/pantryItem/domain/packages';
import { leftAsRead } from '#entities/pantryItem/domain/stockDisplay';
import { stockLeft } from '#entities/pantryItem/domain/stockLeft';
import { usePantryItemBatches } from '#entities/pantryItem/pantryItemData';
import { useUnitIndex, type UnitIndex } from '#entities/unit/unitData';
import { useEstimateWords } from '#features/pantry/hooks/useEstimateWords';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import {
  allLeftTaken,
  amountEntryOf,
  drawsOf,
  insideUsed,
  type CookLine,
  type LineChange,
  type StackOption,
} from '#features/recipes/domain/cookReview';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  formatQuantityDisplay,
  formatQuantityForDisplay,
  formatQuantityForInput,
  formatQuantityWithUnit,
  formatReading,
  resolveQuantityNotation,
  unitLabel,
} from '#utils/formatQuantity';

interface IngredientMatchRowProps {
  line: CookLine;
  /** Its controls show; a line that needs a look always shows them. */
  isOpen: boolean;
  onToggle?: () => void;
  onChange: (change: LineChange) => void;
  /** Asks what one package of the stack holds. */
  onEnterSize: (stack: PantryItem) => void;
  /** Opens the pantry to pick another item; absent with nothing in it. */
  onChooseItem?: () => void;
}

interface Shown {
  units: UnitIndex;
  system: ReadingSystem;
  aboutWords: ReturnType<typeof useEstimateWords>;
}

/** What the line takes, in one sentence: the cook does what this says. */
const takenOf = (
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

/** One ingredient of the cook: what it takes, and what changes that. */
export const IngredientMatchRow: React.FC<IngredientMatchRowProps> = ({
  line,
  isOpen,
  onToggle,
  onChange,
  onEnterSize,
  onChooseItem,
}) => {
  const { t } = useTranslation('recipes');
  const units = useUnitIndex();
  const system = useReadingSystem();
  const aboutWords = useEstimateWords();
  const withoutAccount = useUsesWithoutAccount();
  const { ingredient, options, option, substitutes, substitute } = line;

  const head = (
    <>
      <Text role="bodyStrong" numberOfLines={2}>
        {ingredient.name}
      </Text>
      <Text role="caption" tone="secondary">
        {takenOf(line, t, { units, system, aboutWords })}
      </Text>
      {option?.isChosen && !substitute ? (
        <Text role="caption" tone="secondary">
          {t('cookSheet.chosenBefore')}
        </Text>
      ) : null}
    </>
  );
  const isEditable =
    option !== null || substitutes.length > 0 || onChooseItem !== undefined;

  return (
    <View style={styles.row} testID={recipesTestIDs.cookLine(ingredient.id)}>
      {onToggle && isEditable ? (
        <AppPressable
          style={styles.head}
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityState={{ expanded: isOpen }}
        >
          {head}
        </AppPressable>
      ) : (
        <View style={styles.head}>{head}</View>
      )}

      {isOpen && options.length > 1 ? (
        <ChipScrollRow
          options={options.map(({ stack }) => ({
            key: stack.id,
            label: t('labels.nameWithDetail', {
              name: stack.name,
              detail: formatAmountLeft(stack, system),
            }),
          }))}
          selected={substitute || !option ? [] : option.stack.id}
          onSelect={stackId => onChange({ stackId })}
          edgeFadeColor="surface"
        />
      ) : null}

      {isOpen && onChooseItem ? (
        <View style={styles.linkRow}>
          <TextLink
            label={t(
              option ? 'cookSheet.chooseAnother' : 'cookSheet.chooseItem',
            )}
            onPress={onChooseItem}
            testID={recipesTestIDs.cookChooseItem(ingredient.id)}
          />
        </View>
      ) : null}

      {isOpen && option && !substitute ? (
        <AmountEntryField
          line={line}
          option={option}
          units={units}
          onChange={onChange}
          onEnterSize={onEnterSize}
        />
      ) : null}

      {isOpen && line.reach && !withoutAccount ? (
        <View style={styles.switchRow}>
          <Text role="body">{t('cookSheet.useNextTime')}</Text>
          <BaseSwitch
            accessibilityLabel={t('cookSheet.useNextTime')}
            value={line.reach === 'household'}
            onValueChange={isRemembered => onChange({ isRemembered })}
            testID={recipesTestIDs.cookUseNextTime(ingredient.id)}
          />
        </View>
      ) : null}

      {isOpen && substitutes.length > 0 ? (
        <View style={styles.swaps}>
          <Text role="caption" tone="secondary">
            {t('ingredientMatch.useInstead')}
          </Text>
          <ChipScrollRow
            options={substitutes.map(({ id, label }) => ({
              key: id,
              label,
              testID: recipesTestIDs.cookSubstitute(id),
            }))}
            selected={substitute?.id ?? []}
            // A second press on the picked swap goes back to the ingredient.
            onSelect={id =>
              onChange({ substituteId: id === substitute?.id ? null : id })
            }
            edgeFadeColor="surface"
          />
        </View>
      ) : null}

      {isOpen && option && line.needed && line.place !== 'look' ? (
        <View style={styles.switchRow}>
          <Text role="body">{t('markCookedModal.deductFromPantry')}</Text>
          <BaseSwitch
            accessibilityLabel={ingredient.name}
            value={line.isIncluded}
            onValueChange={isIncluded => onChange({ isIncluded })}
          />
        </View>
      ) : null}
    </View>
  );
};

interface AmountEntryFieldProps
  extends Pick<IngredientMatchRowProps, 'line' | 'onChange' | 'onEnterSize'> {
  option: StackOption;
  units: UnitIndex;
}

/** How much is taken, and what it leaves. */
const AmountEntryField: React.FC<AmountEntryFieldProps> = ({
  line,
  option,
  units,
  onChange,
  onEnterSize,
}) => {
  const { t } = useTranslation('recipes');
  const batches = usePantryItemBatches(option.stack.id);
  const { ingredient, isEstimated } = line;
  const { unitId, all, quantity, asksSize } = amountEntryOf(line, option);
  const unit = units.get(unitId) ?? null;
  const { stack } = option;

  // An estimate of a package is a figure nobody counts in.
  const shown = asksSize && isEstimated ? null : quantity;
  const seed = (value: number | null) =>
    formatQuantityForInput(value, {
      notation: takesParts(unit) ? 'mixed' : 'decimal',
    });
  // The field keeps its own text, so a half-typed "1." survives; it is seeded
  // again only when the amount changes from outside it.
  const [text, setText] = useState(() => seed(shown));
  const [synced, setSynced] = useState(shown);
  if (shown !== synced) {
    setSynced(shown);
    setText(seed(shown));
  }
  // A field holding no amount takes nothing, never the last one.
  const take = (taken: number | null) =>
    onChange({ amount: taken ? { quantity: taken, unitId } : null });

  const counted = withItsUnit(stack);
  const level =
    counted &&
    deductionLevelOf(quantity, takenFromStack(counted, batches, { all, unit }));
  const remainingOf = (): string | null => {
    if (!counted) return null;
    const share = Math.max(0, 1 - (quantity ?? 0) / all);
    const inside = insideAtShare(counted, share, purchasesOf(counted, batches));
    const left = stockLeft(counted, inside);
    const notation = resolveQuantityNotation(left.isDisplayedAsFraction);
    return t('amountInput.remainingAfter', {
      amount: formatQuantityForDisplay(left.quantity, { notation }),
      unit: unitLabel(left.unit, { quantity: left.quantity, notation }),
    });
  };
  return (
    <>
      <AmountInput
        label={t('cookSheet.amountUsed', { unit: unitLabel(unit) })}
        value={text}
        onChangeText={typed => {
          setText(typed);
          const parsed = parseFractionalInput(typed);
          const taken = parsed !== null && parsed > 0 ? parsed : null;
          setSynced(taken);
          take(taken);
        }}
        // Blank over an estimate, which the line words; else nothing is taken.
        placeholder={quantity === null ? '0' : ''}
        unit={unit}
        says={remainingOf()}
        slider={
          level
            ? {
                label: t(
                  level.isOneOfSeveral
                    ? 'partSlider.leftInOpen'
                    : 'partSlider.left',
                ),
                isLabelShown: level.isOneOfSeveral,
                level: level.level,
                max: level.max,
                of: level.of,
                onChange: next => take(level.amountAt(next)),
                testID: recipesTestIDs.cookLineLevel(ingredient.id),
              }
            : null
        }
        testID={recipesTestIDs.cookLineAmount(ingredient.id)}
      />
      {asksSize ? (
        <View style={styles.linkRow}>
          <TextLink
            label={t('labels.enterWhatItHolds')}
            onPress={() => onEnterSize(stack)}
            testID={recipesTestIDs.cookEnterSize(ingredient.id)}
          />
        </View>
      ) : null}
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  row: {
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  head: {
    gap: theme.spacing['2xs'],
  },
  swaps: {
    gap: theme.spacing.xs,
  },
  // A link in a column sits in a row, to keep its own width.
  linkRow: {
    flexDirection: 'row',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
}));
