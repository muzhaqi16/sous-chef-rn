import React from 'react';
import { View } from 'react-native';
import type { FieldErrors } from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { FormInput } from '#components/atoms/FormInput';
import { Reveal } from '#components/atoms/Reveal';
import { Text } from '#components/atoms/Text';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { AmountInput } from '#components/molecules/AmountInput';
import type { PartSliderProps } from '#components/molecules/PartSlider';
import { RadioRow } from '#components/molecules/RadioRow';
import { fromDateKey, toDateKey } from '#domain/dateKey';
import { EMPTY_LEVEL, FULL_LEVEL, partLevelOf } from '#domain/partLevels';
import { toWholeOnes } from '#domain/wholeOnes';
import type {
  CountEntered,
  CountOpening,
  CountUnit,
} from '#entities/pantryItem/domain/countEntry';
import {
  contentsAtLevel,
  sealed,
} from '#entities/pantryItem/domain/openPackage';
import { useUnitIndex } from '#entities/unit/unitData';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useLastOne } from '#hooks/ui/useLastOne';
import {
  formatQuantityDisplay,
  formatQuantityForInput,
  formatQuantityWithUnit,
  unitLabel,
} from '#utils/formatQuantity';
import { localizeNumericHint } from '#utils/formatters/number';
import { parseFractionalInput } from '#utils/fractionUtils';
import { pantryTestIDs } from '../testIDs';
import type { AmountGivenBy } from '../types';
import {
  enteredBy,
  howManyIn,
  type StockCountValues,
} from '#features/pantry/utils/stockCountFormConfig';

interface StockCountFieldsProps {
  /** The stack as recorded, which every part left alone shows. */
  opening: CountOpening;
  values: StockCountValues;
  onChange: (changed: Partial<StockCountValues>) => void;
  errors: FieldErrors<StockCountValues> | undefined;
}

/** Packages whose pieces are counted are counted whole: the open one's have their own field. */
const digitsOf = (text: string) => text.replace(/\D/g, '');

/**
 * A count of a stack: how much there is, and where any beyond the record came
 * from. Each part shows the record until changed.
 */
export const StockCountFields: React.FC<StockCountFieldsProps> = ({
  opening,
  values,
  onChange,
  errors,
}) => {
  const { counted } = opening;
  const entered = enteredBy(opening, values);

  // No gap: a part that slides open brings its own space with it.
  return (
    <View>
      <AmountField
        opening={opening}
        values={values}
        entered={entered}
        onChange={onChange}
        error={errors?.amount?.message}
      />
      {counted.by === 'portions' ? (
        <Reveal open={howManyIn(opening, values) > 0}>
          <View style={styles.revealed}>
            <OpenPiecesField
              each={counted.each}
              recorded={counted.left}
              unit={opening.insideUnit}
              wholeOne={opening.wholeOne}
              value={values.left}
              onChange={left => onChange({ left })}
              error={errors?.left?.message}
            />
          </View>
        </Reveal>
      ) : null}
      <Reveal open={entered.beyond !== null}>
        <View style={styles.revealed}>
          <ExtraStock
            opening={opening}
            entered={entered}
            values={values}
            onChange={onChange}
            priceError={errors?.price?.message}
          />
        </View>
      </Reveal>
    </View>
  );
};

/** What the one the slider is over holds; null unsized, or with only whole ones held. */
function heldInLast(
  { counted, insideUnit }: CountOpening,
  { count }: CountEntered,
  { others, level }: { others: number; level: number },
): { held: number; unit: CountUnit } | null {
  if (counted.by !== 'ones' || !count.packages || !insideUnit) return null;
  const { value: size = null } = counted.open.size ?? {};
  const isWhole = level === EMPTY_LEVEL || (level === FULL_LEVEL && others > 0);
  if (size === null || isWhole) return null;
  return { held: (count.packages.part || 1) * size, unit: insideUnit };
}

/** What a package or a stock holds at a level of its slider, as its field reads it. */
const heldAtLevel = (
  held: { value: number; step: number },
  level: number,
  wholeOne: number | null,
): string => {
  const contents = contentsAtLevel(sealed(held), level) ?? 0;
  return formatQuantityForInput(
    wholeOne === null ? contents : toWholeOnes(contents, wholeOne),
  );
};

/** How many there are, a part-used one as its part, or the one amount there is. */
const AmountField: React.FC<
  Pick<StockCountFieldsProps, 'opening' | 'values' | 'onChange'> & {
    entered: CountEntered;
    error: string | undefined;
  }
> = ({ opening, values, entered, onChange, error }) => {
  const { t } = useTranslation('pantry');
  const { counted, recorded, unit, isPackaged } = opening;
  const wholeOne = counted.by === 'portions' ? 1 : opening.wholeOne;
  const unitInfo = useUnitIndex().get(unit.id) ?? null;
  const seed = formatQuantityForInput(recorded);
  const value = values.amount ?? seed;
  const give = (text: string, by: AmountGivenBy) =>
    onChange(
      text === seed ? { amount: null, by: 'preset' } : { amount: text, by },
    );
  const last = useLastOne(value, text => give(text, 'level'), wholeOne);
  const inLast = heldInLast(opening, entered, last);
  const says =
    inLast &&
    t(last.others > 0 ? 'packageLevel.leftInOpen' : 'addToPantry.amountLeft', {
      count: inLast.held,
      amount: formatQuantityDisplay(inLast.held, inLast.unit),
    });

  const sliderOf = (): Omit<PartSliderProps, 'says'> | null => {
    const testID = pantryTestIDs.packageLevel;
    if (counted.by === 'portions') return null;
    if (counted.by === 'ones') {
      if (wholeOne === 1) return null;
      return {
        label: t(last.others > 0 ? 'partSlider.leftInOpen' : 'partSlider.left'),
        isLabelShown: last.others > 0 && says === null,
        level: last.level,
        of: isPackaged ? 'package' : 'one',
        onChange: last.onChange,
        testID,
      };
    }
    // One amount has no last one: the slider is over what is recorded.
    if (recorded <= 0) return null;
    const all = { value: recorded, step: unitInfo?.step ?? 0 };
    return {
      label: t('partSlider.left'),
      level: partLevelOf((parseFractionalInput(value) ?? 0) / recorded),
      of: 'all',
      onChange: level => give(heldAtLevel(all, level, wholeOne), 'level'),
      testID,
    };
  };

  const isMeasured =
    counted.by === 'amount' &&
    (counted.of === 'measure' || counted.of === 'contents');
  const isWhole = counted.by === 'portions';
  return (
    <AmountInput
      label={
        isMeasured
          ? t('stockCount.howMuch', { unit: unitLabel(unit) })
          : t('stockCount.howMany', {
              unit: unitLabel(unit, { form: 'name', quantity: 2 }),
            })
      }
      value={value}
      onChangeText={text => give(isWhole ? digitsOf(text) : text, 'typed')}
      notation={wholeOne === 1 ? 'decimal' : 'mixed'}
      unit={unitInfo}
      wholeOne={wholeOne}
      error={error}
      says={error ? null : says}
      slider={sliderOf()}
      testID={pantryTestIDs.countAmount}
    />
  );
};

/** The pieces left in the open package, of the `each` a full one holds. */
const OpenPiecesField: React.FC<{
  each: number;
  recorded: number;
  unit: CountUnit | null;
  wholeOne: number | null;
  value: string | null;
  onChange: (value: string | null) => void;
  error: string | undefined;
}> = ({ each, recorded, unit, wholeOne, value, onChange, error }) => {
  const { t } = useTranslation('pantry');
  const seed = formatQuantityForInput(recorded);
  const shown = value ?? seed;
  const pieces = parseFractionalInput(shown) ?? 0;
  const give = (text: string) => onChange(text === seed ? null : text);
  return (
    <AmountInput
      label={t('stockCount.openOneHolds', {
        unit: unitLabel(unit, { form: 'name', quantity: 2 }),
      })}
      value={shown}
      onChangeText={text =>
        give(
          (parseFractionalInput(text) ?? 0) > each
            ? formatQuantityForInput(each)
            : text,
        )
      }
      error={error}
      wholeOne={wholeOne}
      slider={{
        label: t('partSlider.left'),
        level: partLevelOf(pieces / each),
        of: 'package',
        onChange: level =>
          give(heldAtLevel({ value: each, step: 1 }, level, wholeOne)),
        testID: pantryTestIDs.packageLevel,
      }}
      testID={pantryTestIDs.countLeft}
    />
  );
};

/** What saving does with stock beyond the record, answered as already here. */
const ExtraStock: React.FC<
  Pick<StockCountFieldsProps, 'opening' | 'values' | 'onChange'> & {
    entered: CountEntered;
    priceError: string | undefined;
  }
> = ({
  opening: { joins },
  entered: { beyond, takesSource },
  values: { from, expiresOn, price },
  onChange,
  priceError,
}) => {
  const { t } = useTranslation('pantry');
  const asksCost = useBudgetAndPricesEnabled();
  if (!beyond) return null;
  const more = t('stockCount.more', {
    amount: formatQuantityWithUnit(beyond.quantity, beyond.unit),
  });
  const restExpiresOn = joins?.expiresOn ?? null;
  if (!takesSource) {
    return (
      <>
        <Text role="bodyStrong">{more}</Text>
        {restExpiresOn !== null && (
          <Text role="caption" tone="secondary">
            {t('stockCount.joinsRest')}
          </Text>
        )}
      </>
    );
  }
  const dateKey = expiresOn ?? restExpiresOn;
  const dated = () => {
    if (expiresOn) return t('stockCount.ownDate');
    return t(restExpiresOn ? 'stockCount.joinsRest' : 'stockCount.noDateYet');
  };
  return (
    <>
      <Text role="bodyStrong">{more}</Text>
      <Source
        label={t('stockCount.alreadyHere')}
        says={dated()}
        selected={from === 'here'}
        onPress={() => onChange({ from: 'here' })}
        testID={pantryTestIDs.countAlreadyHere}
      >
        <DatePickerField
          presentation="row"
          label={t('stockCount.expires')}
          value={dateKey === null ? null : fromDateKey(dateKey)}
          placeholder={t('stockCount.noDate')}
          onChange={date => {
            const picked = date && toDateKey(date);
            onChange({ expiresOn: picked === restExpiresOn ? null : picked });
          }}
          testID={pantryTestIDs.countExtraDate}
        />
      </Source>
      <Source
        label={t('stockCount.justBought')}
        says={t('stockCount.addsPurchase')}
        selected={from === 'bought'}
        onPress={() => onChange({ from: 'bought' })}
        testID={pantryTestIDs.countJustBought}
      >
        {asksCost ? (
          <FormInput
            label={t('labels.totalPaid')}
            value={price}
            onChangeText={text => onChange({ price: text })}
            placeholder={localizeNumericHint('0.00')}
            keyboardType="decimal-pad"
            error={priceError}
            testID={pantryTestIDs.countPrice}
          />
        ) : null}
      </Source>
    </>
  );
};

/** One answer to where extra stock came from, and what it asks once picked. */
const Source: React.FC<{
  label: string;
  says: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
  children: React.ReactNode;
}> = ({ label, says, children, ...radio }) => (
  <View>
    <RadioRow {...radio} style={styles.source}>
      <View style={styles.sourceWords}>
        <Text role="body">{label}</Text>
        <Text role="caption" tone="secondary">
          {says}
        </Text>
      </View>
    </RadioRow>
    {children ? (
      <Reveal open={radio.selected}>
        <View style={styles.asked}>{children}</View>
      </Reveal>
    ) : null}
  </View>
);

const styles = StyleSheet.create(theme => ({
  revealed: {
    gap: theme.spacing.sm,
    paddingTop: theme.layout.stackGap,
  },
  source: {
    gap: theme.spacing.sm,
    minHeight: theme.sizes.touchTarget.min,
  },
  sourceWords: {
    flex: 1,
  },
  // Under its answer's words, past the radio mark.
  asked: {
    paddingTop: theme.spacing.sm,
    paddingStart: theme.sizes.icon.sm + theme.spacing.sm,
  },
}));
