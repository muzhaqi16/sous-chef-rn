import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import { AppPressable } from '#components/atoms/AppPressable';
import { BaseSwitch } from '#components/atoms/BaseSwitch';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { FractionInput } from '#components/molecules/FractionInput';
import { readingOf, type Amount, type ReadingSystem } from '#domain/measure';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { leftAsRead } from '#entities/pantryItem/domain/stockDisplay';
import { useUnitIndex, type UnitIndex } from '#entities/unit/unitData';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import {
  allLeftTaken,
  amountEntryOf,
  drawsOf,
  insideUsed,
  inTwoFigures,
  sharesOf,
  type CookLine,
  type LineChange,
  type PackageShare,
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
}

/** Less of a package than this is a little of it, in words. */
const LITTLE = 1 / 16;

/** What the line takes, in one sentence: the cook does what this says. */
const takenOf = (
  line: CookLine,
  t: Translate<'recipes'>,
  { units, system }: Shown,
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
      const unit = units.get(amount.unitId);
      if (!inside && unit?.type === 'COUNT' && amount.quantity < LITTLE) {
        return t('cookSheet.takesLittle', { name, amount: worded(needed) });
      }
      const reading = inside && readingOf(inside, system);
      const about =
        reading &&
        formatReading({ ...reading, value: inTwoFigures(reading.value) });
      return t('cookSheet.takesAbout', {
        name,
        amount: worded(needed),
        about: about ?? asLeft(amount),
      });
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

const SHARE_WORDS: Partial<Record<PackageShare, TranslationKey<'recipes'>>> = {
  little: 'cookSheet.shareLittle',
  opened: 'cookSheet.shareOpened',
  all: 'cookSheet.shareAll',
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
  const withoutAccount = useUsesWithoutAccount();
  const { ingredient, options, option, substitutes, substitute } = line;

  const head = (
    <>
      <Text role="bodyStrong" numberOfLines={2}>
        {ingredient.name}
      </Text>
      <Text role="caption" tone="secondary">
        {takenOf(line, t, { units, system })}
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

      {isOpen && !substitute ? (
        <AmountEntryField
          line={line}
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

/**
 * How much is taken: an amount, or a share of a package its unit can't
 * measure. The input keeps one place in both, as typing in it can turn one
 * into the other.
 */
const AmountEntryField: React.FC<
  Pick<IngredientMatchRowProps, 'line' | 'onChange' | 'onEnterSize'> & {
    units: UnitIndex;
  }
> = ({ line, units, onChange, onEnterSize }) => {
  const { t } = useTranslation('recipes');
  const { ingredient, option, amount, isEstimated } = line;
  const entry = amountEntryOf(line);
  if (!option || !entry) return null;
  const { stack } = option;
  const shares = entry.by === 'share' ? sharesOf(stack) : [];
  const asksSize = entry.by === 'share' && !entry.isSizeKnown;
  const picked = shares.find(
    ({ quantity }) =>
      !isEstimated &&
      amount?.unitId === stack.unitId &&
      amount.quantity === quantity,
  );
  return (
    <>
      {shares.length > 0 ? (
        <ChipScrollRow
          options={shares.map(({ share, quantity }) => {
            const words = SHARE_WORDS[share];
            return {
              key: share,
              label: words ? t(words) : formatQuantityForDisplay(quantity),
              testID: recipesTestIDs.cookShare(ingredient.id, share),
            };
          })}
          selected={picked?.share ?? []}
          onSelect={key => {
            const share = shares.find(offered => offered.share === key);
            if (!share) return;
            // A second press on the picked share goes back to the recipe's amount.
            onChange({
              amount:
                share === picked
                  ? undefined
                  : { quantity: share.quantity, unitId: stack.unitId },
            });
          }}
          edgeFadeColor="surface"
        />
      ) : null}
      {entry.unitId ? (
        <AmountInput
          // An estimate of a package is a figure nobody counts in.
          amount={asksSize && isEstimated ? null : amount}
          unitId={entry.unitId}
          units={units}
          testID={recipesTestIDs.cookLineAmount(ingredient.id)}
          onChange={onChange}
        />
      ) : null}
      {asksSize ? (
        <View style={styles.linkRow}>
          <TextLink
            label={t('cookSheet.enterSize')}
            onPress={() => onEnterSize(stack)}
            testID={recipesTestIDs.cookEnterSize(ingredient.id)}
          />
        </View>
      ) : null}
    </>
  );
};

const AmountInput: React.FC<{
  amount: Amount | null;
  unitId: string;
  units: UnitIndex;
  testID: string;
  onChange: (change: LineChange) => void;
}> = ({ amount, unitId, units, testID, onChange }) => {
  const { t } = useTranslation('recipes');
  const unit = units.get(unitId);
  const quantity = amount?.unitId === unitId ? amount.quantity : null;
  const seed = (value: number | null) =>
    formatQuantityForInput(value, {
      notation: unit?.isDisplayedAsFraction ? 'mixed' : 'decimal',
    });
  // The field keeps its own text, so a half-typed "1." survives; it is seeded
  // again only when the amount changes from outside it.
  const [text, setText] = useState(() => seed(quantity));
  const [synced, setSynced] = useState(quantity);
  if (quantity !== synced) {
    setSynced(quantity);
    setText(seed(quantity));
  }
  return (
    <FractionInput
      label={t('cookSheet.amountUsed', { unit: unitLabel(unit) })}
      value={text}
      onChangeText={typed => {
        setText(typed);
        // A field holding no amount takes nothing, never the last one.
        const parsed = parseFractionalInput(typed);
        const next = parsed !== null && parsed > 0 ? parsed : null;
        setSynced(next);
        onChange({ amount: next === null ? null : { quantity: next, unitId } });
      }}
      testID={testID}
    />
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
