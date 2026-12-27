import React, { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { useOpening } from '#hooks/ui/useOpening';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import {
  ThemedTextInput,
  type ThemedTextInputRef,
} from '#components/atoms/themedComponents';
import { Text } from '#components/atoms/Text';
import { formatQuantityForInput } from '#utils/formatQuantity';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  currencySymbol,
  formatNumberForInput,
  localizeNumericHint,
} from '#utils/formatters/number';
import {
  shownUnitPrice,
  totalFromUnitPrice,
  unitPriceFromTotal,
} from '#entities/shoppingList/domain/purchasePrice';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import { PerUnitHint } from '#features/shoppingList/components/PerUnitHint';
import { BoughtAtLine } from '#features/shoppingList/components/BoughtAtLine';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import {
  parseMoneyInput,
  reportValidationErrors,
  withinQuantityCap,
} from '#utils/validation/common';
import { purchaseAmountSchema } from './purchaseAmountFormConfig';
import { useFormatCurrency } from '#hooks/settings/useMoney';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';

interface PurchaseAmountSheetItem {
  id: string;
  itemName: string;
  requestedQuantity: number;
  unitName: string | null;
  /** Per unit; the sheet hints its total from it × `requestedQuantity`. */
  estimatedPrice: number | null;
}

interface PurchaseAmountSheetProps {
  visible: boolean;
  item: PurchaseAmountSheetItem | null;
  /** The code the list records a price in (`useListCurrency`); null names none. */
  currency: string | null;
  /** Where the item is bought unless another store is picked for it. */
  store: PurchaseStore | null;
  /** The list's household, whose usual stores a pick lists first. */
  homeId: string | null;
  onClose: () => void;
  /**
   * `totalPrice` is what the shopper paid for the whole quantity — the receipt
   * line — not a per-unit price. The caller converts for the API. `picked` is
   * the store chosen for this item alone.
   */
  onConfirm: (
    quantity: number,
    totalPrice: number | null,
    picked: PurchaseStore | null,
  ) => void;
  loading?: boolean;
  /** A line under the price on what a typed price per unit means, if any. */
  describePrice?: (unitPrice: number) => string | null;
  /** False on a list that does not ask for prices: the amount alone. */
  askPrice?: boolean;
}

/** A quantity the form accepts, or null while it holds none. */
const usableQuantity = (input: string): number | null => {
  const quantity = parseDecimalInput(input);
  return quantity > 0 && withinQuantityCap(input) ? quantity : null;
};

/**
 * Empty string when unknown, so the input shows its placeholder rather than
 * "0", and the device's separator so the keypad can retype what it shows.
 */
const formatPrice = (price: number | null): string =>
  formatNumberForInput(price);

type PurchaseAmountFormProps = Omit<
  PurchaseAmountSheetProps,
  'visible' | 'item'
> & { item: PurchaseAmountSheetItem };

interface AmountFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  onBlur: () => void;
  error?: string;
  /** The input, which a refused confirm focuses. */
  ref: React.Ref<ThemedTextInputRef>;
  prefix?: string | null;
  suffix?: string | null;
  maxLength: number;
  placeholder?: string;
  testID: string;
  errorTestID: string;
}

/** One amount in a box with its currency or unit, its error below. */
const AmountField: React.FC<AmountFieldProps> = ({
  label,
  value,
  onChangeText,
  onBlur,
  error,
  ref,
  prefix,
  suffix,
  maxLength,
  placeholder,
  testID,
  errorTestID,
}) => {
  const field = useLabelledField({ label, error });
  const variantStyles = styles.useVariants({ error: !!error });

  return (
    <View>
      <SectionHeader
        variant="overline"
        style={variantStyles.sectionLabel}
        {...field.labelProps}
      >
        {label}
      </SectionHeader>
      <View style={variantStyles.inputRow}>
        {prefix ? (
          <Text role="body" tone="secondary" style={variantStyles.prefix}>
            {prefix}
          </Text>
        ) : null}
        <ThemedTextInput
          ref={ref}
          style={variantStyles.input}
          value={value}
          onChangeText={onChangeText}
          onBlur={onBlur}
          keyboardType="decimal-pad"
          selectTextOnFocus
          maxLength={maxLength}
          placeholder={placeholder}
          testID={testID}
          {...field.inputProps}
        />
        {suffix ? (
          <Text role="body" tone="secondary" style={variantStyles.affix}>
            {suffix}
          </Text>
        ) : null}
      </View>
      {error ? (
        <Text
          role="error"
          tone="error"
          style={variantStyles.fieldError}
          testID={errorTestID}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
};

/** One opening, on the requested quantity and no price. */
const PurchaseAmountForm: React.FC<PurchaseAmountFormProps> = ({
  item,
  currency,
  store,
  homeId,
  onClose,
  onConfirm,
  loading = false,
  describePrice,
  askPrice = true,
}) => {
  const { t } = useTranslation('shoppingList');
  const money = useFormatCurrency();

  // The seed is read back by the parsers, so it must carry the device's
  // separator; a period reads as grouping on a comma device.
  const { control, handleSubmit, formState } = useForm({
    resolver: yupResolver(purchaseAmountSchema),
    defaultValues: {
      quantity: formatQuantityForInput(item.requestedQuantity, {
        notation: 'decimal',
      }),
      totalPaid: '',
    },
    mode: 'onTouched',
  });
  const [picked, setPicked] = useState<PurchaseStore | null>(null);
  useSheetUnsavedInput(formState.isDirty || picked !== null);
  const boughtAt = picked ?? store;

  // The estimate is the field's hint, never its value: confirmed unread, it
  // would record a guess as the price paid, which the API never counts. With
  // prices off the sheet suggests no price at all.
  const showPrices = useBudgetAndPricesEnabled();
  const estimatedTotal = showPrices
    ? totalFromUnitPrice(item.estimatedPrice, item.requestedQuantity)
    : null;

  const [quantityInput, priceInput] = useWatch({
    control,
    name: ['quantity', 'totalPaid'],
  });
  const parsedQty = usableQuantity(quantityInput);
  const parsedTotal = parseMoneyInput(priceInput);
  const perUnitPrice = shownUnitPrice(parsedTotal, parsedQty);
  const priceNote =
    showPrices && describePrice && parsedQty != null && parsedTotal != null
      ? describePrice(unitPriceFromTotal(parsedTotal, parsedQty) ?? parsedTotal)
      : null;

  const confirm = handleSubmit(values => {
    onConfirm(
      parseDecimalInput(values.quantity),
      parseMoneyInput(values.totalPaid) ?? null,
      picked,
    );
  }, reportValidationErrors);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('purchaseAmountSheet.title')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void confirm();
            },
            loading,
          }}
        />
      </SheetHeaderSlot>
      <View style={styles.sections}>
        <Text role="heading" style={styles.itemName}>
          {item.itemName}
        </Text>

        <Controller
          control={control}
          name="quantity"
          render={({ field, fieldState }) => (
            <AmountField
              ref={field.ref}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              label={t('labels.quantity')}
              suffix={item.unitName}
              maxLength={10}
              testID={shoppingListTestIDs.purchaseQuantityInput}
              errorTestID={shoppingListTestIDs.purchaseQuantityError}
            />
          )}
        />

        {askPrice ? (
          <View>
            <Controller
              control={control}
              name="totalPaid"
              render={({ field, fieldState }) => (
                <AmountField
                  ref={field.ref}
                  value={field.value}
                  onChangeText={field.onChange}
                  onBlur={field.onBlur}
                  error={fieldState.error?.message}
                  label={t('labels.totalPaid')}
                  prefix={currency ? currencySymbol(currency) : null}
                  maxLength={16}
                  placeholder={
                    estimatedTotal == null
                      ? localizeNumericHint(
                          t('purchaseAmountSheet.pricePlaceholder'),
                        )
                      : formatPrice(estimatedTotal)
                  }
                  testID={shoppingListTestIDs.purchasePriceInput}
                  errorTestID={shoppingListTestIDs.purchasePriceError}
                />
              )}
            />
            {perUnitPrice != null ? (
              <PerUnitHint
                price={money(perUnitPrice, currency)}
                unit={item.unitName}
                style={styles.perUnitHint}
              />
            ) : null}
            {priceNote ? (
              <Text
                role="caption"
                tone="secondary"
                style={styles.perUnitHint}
                testID={shoppingListTestIDs.purchasePriceNote}
              >
                {priceNote}
              </Text>
            ) : null}
          </View>
        ) : null}

        {boughtAt || showPrices ? (
          <BoughtAtLine
            store={boughtAt}
            homeId={homeId}
            canChange
            onPick={setPicked}
            testID={shoppingListTestIDs.purchaseStore}
            fieldTestID={shoppingListTestIDs.purchaseStoreField}
          />
        ) : null}
      </View>
    </>
  );
};

/**
 * Records the actual purchased amounts, pre-filled with the requested quantity.
 * It asks for the total paid because that is what the receipt shows; a hint
 * gives the per-unit split.
 */
export const PurchaseAmountSheet: React.FC<PurchaseAmountSheetProps> = ({
  visible,
  item,
  ...form
}) => {
  const open = visible && item !== null;
  const opening = useOpening(open, item);
  // The line now, or while closing the one it opened on. A new line seeds a
  // fresh form; a change to the same line leaves what is typed.
  const shown = item ?? opening?.payload;

  // No snap points: sized to its content, gorhom's lift seats it on the
  // keyboard. `view`, never the keyboard-aware `form`: that pads by the
  // keyboard's height, which a content-sized sheet grows by, scrolling the
  // header off the top.
  return (
    <Sheet
      visible={open}
      onDismiss={form.onClose}
      snapPoints={[]}
      enableDynamicSizing
      headerFromContent
    >
      {opening && shown ? (
        <PurchaseAmountForm
          key={`${opening.id}:${shown.id}`}
          item={shown}
          {...form}
        />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  // The sheet insets its content by the page gutter already.
  sections: {
    gap: theme.layout.stackGap,
  },
  itemName: {
    textAlign: 'center',
  },
  sectionLabel: {
    marginBottom: theme.spacing.sm,
  },
  fieldError: {
    marginTop: theme.spacing.xs,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: theme.borderWidth.hairline,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    borderColor: theme.colors.controlBorder,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.md,
    variants: {
      error: {
        true: { borderColor: theme.colors.error },
      },
    },
  },
  input: {
    flex: 1,
    ...theme.type.subheading,
    paddingVertical: theme.spacing.md,
    color: theme.colors.textPrimary,
  },
  affix: {
    marginLeft: theme.spacing.sm,
  },
  perUnitHint: {
    marginTop: theme.spacing.xs,
  },
  prefix: {
    marginRight: theme.spacing.sm,
  },
}));
