import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Controller } from 'react-hook-form';
import { useTranslation } from '#i18n';
import { useReceiptMoney } from '../hooks/useReceiptCurrency';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { Text } from '#components/atoms/Text';
import { FormInput } from '#components/atoms/FormInput';
import { DropdownStack } from '#components/atoms/DropdownStack';
import { AmountInput } from '#components/molecules/AmountInput';
import { Button } from '#components/molecules/Button';
import { SettingSwitch } from '#components/molecules/SettingSwitch';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { ItemAutocompleteField } from '#features/catalog/ui/autocomplete/ItemAutocompleteField';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import { PackageContentsFields } from '#features/catalog/ui/PackageContentsFields';
import { localizeNumericHint } from '#utils/formatters/number';
import type { ReceiptReviewLine } from '../utils/receiptReviewLines';
import type { ReceiptCandidate } from '../domain/receiptMatch';
import { REFUSED_FIELDS } from '#features/receipts/utils/receiptLineFormConfig';
import { receiptsTestIDs } from '../testIDs';
import {
  useReceiptLineForm,
  type ReceiptLineFormOptions,
} from '../hooks/useReceiptLineForm';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { useRefusedField } from '#hooks/ui/useRefusedField';
import type { ReceiptLineFact } from '#features/receipts/domain/lineFact';

// The picker's choice for a line that is a purchase of its own.
const NEW_PURCHASE = 'new';

interface ReceiptLineFormProps extends ReceiptLineFormOptions {
  /** False for a line already left out, where leaving it out does nothing. */
  canLeaveOut: boolean;
  /** Items the API proposes for the line, best first. */
  candidates: readonly ReceiptCandidate[];
  /** Why the API refused the line last, and the fact it named. */
  refusal?: { message: string; on?: ReceiptLineFact };
  onRemove: () => void;
}

// Mounted per opening, so the defaults are the form's seed and no reset runs.
const ReceiptLineForm: React.FC<ReceiptLineFormProps> = ({
  canLeaveOut,
  candidates,
  refusal,
  onRemove,
  ...options
}) => {
  const { line, onClose } = options;
  const { t } = useTranslation('receipts');
  const money = useReceiptMoney();
  const {
    form,
    isDirty,
    itemId,
    ticksOff,
    countsPackages,
    isSized,
    amountUnit,
    isAttached,
    earlier,
    chooseEarlier,
    nameTyped,
    selectItem,
    selectCandidate,
    stockingChanged,
    unitTyped,
    selectUnit,
    sizeUnitTyped,
    selectSizeUnit,
    save,
  } = useReceiptLineForm(options);
  const { control } = form;
  useSheetUnsavedInput(isDirty);

  const refusedOn = refusal?.on ? REFUSED_FIELDS[refusal.on] : null;
  useRefusedField(form, refusedOn, refusal?.message);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('receipts.review.editTitle')}
          onClose={onClose}
          confirm={{ onPress: save, testID: receiptsTestIDs.lineSave }}
        />
      </SheetHeaderSlot>

      <View style={styles.printed}>
        <Text role="caption" tone="secondary">
          {t('receipts.review.printedLabel')}
        </Text>
        <View style={styles.printedRow}>
          <Text role="bodyStrong" style={styles.printedText}>
            {line.printed}
          </Text>
          {line.price !== undefined && (
            <Text role="bodyStrong">{money(line.price)}</Text>
          )}
        </View>
      </View>

      <DropdownStack>
        <View style={styles.field}>
          <Controller
            control={control}
            name="itemName"
            render={({ field, fieldState }) => (
              <ItemAutocompleteField
                chaining={{ inputRef: field.ref }}
                variant="inline"
                label={t('labels.itemName')}
                value={field.value}
                onChangeText={text => {
                  field.onChange(text);
                  nameTyped();
                }}
                // No unit from the suggestion: its default is the unit a recipe
                // uses, and a blank one stocks the item in its tracking unit.
                onSelectItem={item => selectItem(item.id)}
                placeholder={t('receipts.review.productPlaceholder')}
                required
                error={fieldState.error?.message}
                testID={receiptsTestIDs.lineProduct}
              />
            )}
          />
          {candidates.length > 0 && (
            <View style={styles.suggestions}>
              <Text role="caption" tone="secondary">
                {t('labels.suggested')}
              </Text>
              <ChipScrollRow
                options={candidates.map((candidate, at) => ({
                  key: candidate.itemId,
                  label:
                    candidate.detail === null
                      ? candidate.itemName
                      : t('labels.nameWithDetail', {
                          name: candidate.itemName,
                          detail: candidate.detail,
                        }),
                  testID: receiptsTestIDs.lineSuggestion(at),
                }))}
                selected={itemId}
                onSelect={key => {
                  const picked = candidates.find(
                    candidate => candidate.itemId === key,
                  );
                  if (picked) selectCandidate(picked);
                }}
                edgeFadeColor="surface"
              />
            </View>
          )}
        </View>

        {earlier.options.length > 1 || earlier.note ? (
          <View style={styles.suggestions}>
            <Text role="caption" tone="secondary">
              {t('receipts.review.earlierTitle')}
            </Text>
            {earlier.note ? (
              <Text role="caption" tone="tertiary">
                {earlier.note}
              </Text>
            ) : null}
            {earlier.options.length > 1 ? (
              <ChipScrollRow
                options={earlier.options.map(({ id, label }) => ({
                  key: id ?? NEW_PURCHASE,
                  label,
                  testID:
                    id === null
                      ? receiptsTestIDs.lineNewPurchase
                      : receiptsTestIDs.lineEarlierPurchase(id),
                }))}
                selected={earlier.pickedId ?? NEW_PURCHASE}
                onSelect={key =>
                  chooseEarlier(key === NEW_PURCHASE ? null : key)
                }
                edgeFadeColor="surface"
              />
            ) : null}
            {isAttached ? (
              <Text role="caption" tone="tertiary">
                {t('receipts.review.earlierBody')}
              </Text>
            ) : null}
            {isAttached && refusal && !refusedOn ? (
              <Text
                role="error"
                tone="error"
                testID={receiptsTestIDs.lineRefusal}
              >
                {refusal.message}
              </Text>
            ) : null}
          </View>
        ) : null}

        {!!ticksOff && (
          <Controller
            control={control}
            name="offList"
            render={({ field }) => (
              <SettingSwitch
                title={t('receipts.review.tickOffTitle')}
                description={t('receipts.review.tickOffBody', {
                  name: ticksOff,
                })}
                value={!field.value}
                onValueChange={on => field.onChange(!on)}
                testID={receiptsTestIDs.lineTickOff}
                containerStyle={styles.listToggle}
              />
            )}
          />
        )}

        {!isAttached && (
          <Controller
            control={control}
            name="notStocked"
            render={({ field }) => (
              <SettingSwitch
                title={t('receipts.review.notStockedTitle')}
                description={t('receipts.review.notStockedBody')}
                value={field.value}
                onValueChange={on => {
                  field.onChange(on);
                  stockingChanged(on);
                }}
                testID={receiptsTestIDs.lineNotStocked}
                containerStyle={styles.listToggle}
              />
            )}
          />
        )}

        <Controller
          control={control}
          name="quantityInput"
          render={({ field: quantity, fieldState: quantityState }) => (
            <AmountInput
              ref={quantity.ref}
              label={t('labels.quantity')}
              value={quantity.value}
              onChangeText={quantity.onChange}
              required
              error={quantityState.error?.message}
              testID={receiptsTestIDs.lineQuantity}
              unit={amountUnit}
              wholeOne={isSized ? 1 : null}
              unitField={
                <Controller
                  control={control}
                  name="unitValue"
                  render={({ field, fieldState }) => (
                    <UnitAutocompleteField
                      chaining={{ inputRef: field.ref }}
                      variant="inline"
                      // The sheet sizes to its content, and the few fields below
                      // are shorter than the absolute suggestion list.
                      reserveDropdownSpace
                      label={t('labels.unit')}
                      value={field.value}
                      onChangeText={text => {
                        field.onChange(text);
                        unitTyped(text);
                      }}
                      onUnitSelected={(id, _name, pickedType) =>
                        selectUnit(id, pickedType)
                      }
                      placeholder={t('labels.pcsKgEtc')}
                      error={fieldState.error?.message}
                    />
                  )}
                />
              }
            />
          )}
        />

        {!!countsPackages && (
          <Controller
            control={control}
            name="sizeInput"
            rules={{ deps: ['quantityInput', 'sizeUnitDisplay'] }}
            render={({ field: size, fieldState: sizeState }) => (
              <Controller
                control={control}
                name="sizeUnitDisplay"
                render={({ field: unit, fieldState: unitState }) => (
                  <PackageContentsFields
                    variant="inline"
                    reserveDropdownSpace
                    sizeRef={size.ref}
                    unitRef={unit.ref}
                    size={size.value}
                    onSizeChange={size.onChange}
                    sizeError={sizeState.error?.message}
                    unit={unit.value}
                    onUnitChange={text => {
                      unit.onChange(text);
                      sizeUnitTyped();
                    }}
                    onUnitSelected={(id, _name, pickedType) =>
                      selectSizeUnit(id, pickedType)
                    }
                    unitError={unitState.error?.message}
                    sizeTestID={receiptsTestIDs.lineSize}
                    unitTestID={receiptsTestIDs.lineSizeUnit}
                  />
                )}
              />
            )}
          />
        )}

        <Controller
          control={control}
          name="priceInput"
          render={({ field, fieldState }) => (
            <FormInput
              ref={field.ref}
              label={t('labels.totalPaid')}
              value={field.value}
              onChangeText={field.onChange}
              placeholder={localizeNumericHint('0.00')}
              keyboardType="decimal-pad"
              error={fieldState.error?.message}
            />
          )}
        />
      </DropdownStack>

      {!!canLeaveOut && (
        <Button variant="ghost" icon="close-circle-outline" onPress={onRemove}>
          {t('receipts.review.dontAdd')}
        </Button>
      )}
    </>
  );
};

interface ReceiptLineSheetProps extends Omit<ReceiptLineFormProps, 'line'> {
  visible: boolean;
  /** The line being edited, kept after closing so the sheet animates out full. */
  line: ReceiptReviewLine | null;
  /** Changes on every opening, so each one starts from the saved choice. */
  opening: number;
}

/** Picks the product a receipt line is, with its amount and price. */
export const ReceiptLineSheet: React.FC<ReceiptLineSheetProps> = ({
  visible,
  line,
  opening,
  ...form
}) => (
  <Sheet
    mode="form"
    headerFromContent
    visible={visible ? !!line : false}
    onDismiss={form.onClose}
    contentContainerStyle={styles.content}
  >
    {!!line && <ReceiptLineForm key={opening} line={line} {...form} />}
  </Sheet>
);

// The sheet stacks its blocks, `DropdownStack`'s rows among them.
const styles = StyleSheet.create(theme => ({
  content: {
    paddingBottom: theme.spacing.md,
  },
  printed: {
    padding: theme.spacing.md,
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.surfaceVariant,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  printedRow: {
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
  printedText: {
    flex: 1,
  },
  // The product field and the suggestions under it.
  field: {
    gap: theme.spacing.sm,
  },
  suggestions: {
    gap: theme.spacing.xs,
  },
  listToggle: {
    paddingHorizontal: 0,
    borderBottomWidth: theme.borderWidth.none,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
}));
