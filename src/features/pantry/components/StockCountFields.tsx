import React from 'react';
import { View } from 'react-native';
import type { FieldErrors } from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { FormInput } from '#components/atoms/FormInput';
import { Reveal } from '#components/atoms/Reveal';
import { Text } from '#components/atoms/Text';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { EditableCounter } from '#components/molecules/EditableCounter';
import { FractionInput } from '#components/molecules/FractionInput';
import { RadioRow } from '#components/molecules/RadioRow';
import { fromDateKey, toDateKey } from '#domain/dateKey';
import type {
  CountEntered,
  CountOpening,
} from '#entities/pantryItem/domain/countEntry';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import {
  formatQuantityForInput,
  formatQuantityWithUnit,
  resolveQuantityNotation,
  unitLabel,
} from '#utils/formatQuantity';
import { localizeNumericHint } from '#utils/formatters/number';
import { parseFractionalInput } from '#utils/fractionUtils';
import { pantryTestIDs } from '../testIDs';
import { PackageLevelSlider } from '../ui/PackageLevelSlider';
import { packageLevelWords } from '../utils/packageLevelWords';
import {
  enteredBy,
  howManyIn,
  type StockCountValues,
} from './stockCountFormConfig';

interface StockCountFieldsProps {
  /** The stack as recorded, which every part left alone shows. */
  opening: CountOpening;
  values: StockCountValues;
  onChange: (changed: Partial<StockCountValues>) => void;
  errors: FieldErrors<StockCountValues> | undefined;
}

/** Packages are counted whole: how full the open one is has its own control. */
const digitsOf = (text: string) => text.replace(/\D/g, '');

/**
 * A count of a stack: how many, how much is left in the open one, and where
 * any beyond the record came from. Each part shows the record until changed.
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
        value={values.amount}
        onChange={amount => onChange({ amount })}
        error={errors?.amount?.message}
      />
      {counted.by === 'level' || counted.by === 'portions' ? (
        <Reveal open={howManyIn(opening, values) > 0}>
          <View style={styles.revealed}>
            <OpenPackageField
              opening={opening}
              values={values}
              onChange={onChange}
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

/** How many there are, or the one amount of stock no count of packages says. */
const AmountField: React.FC<{
  opening: CountOpening;
  value: string | null;
  onChange: (value: string | null) => void;
  error: string | undefined;
}> = ({ opening: { counted, recorded, unit }, value, onChange, error }) => {
  const { t } = useTranslation('pantry');
  const isMeasured =
    counted.by === 'amount' &&
    (counted.of === 'measure' || counted.of === 'contents');
  const isWhole = counted.by === 'level' || counted.by === 'portions';
  const seed = formatQuantityForInput(recorded, {
    notation: isMeasured
      ? resolveQuantityNotation(unit.isDisplayedAsFraction)
      : 'mixed',
  });
  const field = {
    value: value ?? seed,
    onChangeText: (typed: string) => {
      const text = isWhole ? digitsOf(typed) : typed;
      onChange(text === seed ? null : text);
    },
    error,
    testID: pantryTestIDs.countAmount,
  };
  return isMeasured ? (
    <FractionInput
      {...field}
      label={t('stockCount.howMuch', { unit: unitLabel(unit) })}
    />
  ) : (
    <EditableCounter
      {...field}
      label={t('stockCount.howMany', {
        unit: unitLabel(unit, { form: 'name', quantity: 2 }),
      })}
      notation={isWhole ? 'decimal' : 'mixed'}
    />
  );
};

/** How much the open package holds: judged by eye, or its pieces counted. */
const OpenPackageField: React.FC<
  Pick<StockCountFieldsProps, 'opening' | 'values' | 'onChange'> & {
    error: string | undefined;
  }
> = ({ opening, values, onChange, error }) => {
  const { t } = useTranslation('pantry');
  const { counted, insideUnit } = opening;
  if (counted.by === 'level') {
    const { open } = counted;
    const level = values.level ?? open.level;
    const says = packageLevelWords(open, level, insideUnit);
    return (
      <>
        <View style={styles.openOne}>
          <Text role="label">
            {howManyIn(opening, values) <= 1
              ? t('packageLevel.label')
              : t('stockCount.openOne')}
          </Text>
          <Text role="body" tone="secondary">
            {says}
          </Text>
        </View>
        <PackageLevelSlider
          level={level}
          onChange={next =>
            onChange({ level: next === open.level ? null : next })
          }
          says={says}
          // The count above it says how many there are.
          others={0}
        />
      </>
    );
  }
  if (counted.by !== 'portions') return null;
  const seed = formatQuantityForInput(counted.left);
  return (
    <EditableCounter
      label={t('stockCount.openOneHolds', {
        unit: unitLabel(insideUnit, { form: 'name', quantity: 2 }),
      })}
      value={values.left ?? seed}
      onChangeText={typed => {
        const pieces = parseFractionalInput(typed);
        const left =
          pieces !== null && pieces > counted.each
            ? formatQuantityForInput(counted.each)
            : typed;
        onChange({ left: left === seed ? null : left });
      }}
      error={error}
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
  openOne: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: theme.spacing.sm,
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
