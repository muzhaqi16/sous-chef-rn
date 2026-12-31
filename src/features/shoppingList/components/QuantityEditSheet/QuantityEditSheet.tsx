import React from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { AmountInput } from '#components/molecules/AmountInput';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import { UnitAutocompleteField } from '#features/catalog/ui/autocomplete/UnitAutocompleteField';
import type { QuantityEditItem } from '#features/shoppingList/hooks/useQuantityEditModal';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { useOpening } from '#hooks/ui/useOpening';
import { formatQuantityForInput } from '#utils/formatQuantity';
import { reportValidationErrors } from '#utils/validation/common';
import {
  quantityEditSchema,
  type QuantityEditFormValues,
} from '#features/shoppingList/utils/quantityEditFormConfig';

interface QuantityEditSheetProps {
  visible: boolean;
  item: QuantityEditItem | null;
  onClose: () => void;
  /** The amount as typed, in `unitId`, or in the line's own unit with null. */
  onSave: (quantity: string, unitId: string | null) => void;
  loading?: boolean;
}

type QuantityEditFormProps = Omit<
  QuantityEditSheetProps,
  'visible' | 'item'
> & {
  item: QuantityEditItem;
};

/** One opening, seeded from the line as it opened. */
const QuantityEditForm: React.FC<QuantityEditFormProps> = ({
  item,
  onClose,
  onSave,
  loading = false,
}) => {
  const { t } = useTranslation('shoppingList');
  const {
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { isDirty },
  } = useForm<QuantityEditFormValues>({
    resolver: yupResolver(quantityEditSchema),
    defaultValues: {
      quantityInput: formatQuantityForInput(item.quantity),
      unit: item.unitName ?? '',
      unitId: item.unitId,
    },
  });
  useSheetUnsavedInput(isDirty);
  const [unit, unitId] = useWatch({ control, name: ['unit', 'unitId'] });
  const { unitNamedBy } = useHeldUnitResolver();
  const { resolveUnitId } = useResolveUnit();

  const save = handleSubmit(async values => {
    // The seed is rounded: untouched, it is never written back.
    if (!isDirty) {
      onClose();
      return;
    }
    // A unit typed and not picked goes as the unit it names; blank keeps the
    // one the amount was shown in.
    const typed = values.unit.trim();
    const keepsUnit = typed === '' || typed === item.unitName;
    const savedUnitId = keepsUnit
      ? values.unitId ?? item.unitId
      : await resolveUnitId(values.unitId, typed);
    if (!keepsUnit && !savedUnitId) {
      setError('unit', { message: t('errors.unknownUnit') });
      return;
    }
    onSave(values.quantityInput, savedUnitId);
  }, reportValidationErrors);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('quantityEditSheet.title')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void save();
            },
            loading,
            testID: shoppingListTestIDs.quantityEditSaveButton,
          }}
        />
      </SheetHeaderSlot>
      <Controller
        control={control}
        name="quantityInput"
        render={({ field: quantity, fieldState: quantityState }) => (
          <AmountInput
            ref={quantity.ref}
            label={t('labels.quantity')}
            required
            value={quantity.value}
            onChangeText={quantity.onChange}
            error={quantityState.error?.message}
            testID={shoppingListTestIDs.quantityEditInput}
            unit={unitNamedBy(unitId, unit) ?? null}
            unitField={
              <Controller
                control={control}
                name="unit"
                render={({ field, fieldState }) => (
                  <UnitAutocompleteField
                    chaining={{ inputRef: field.ref }}
                    variant="inline"
                    // The sheet sizes to its content, which the absolute
                    // suggestion list would open past.
                    reserveDropdownSpace
                    label={t('labels.unit')}
                    value={field.value}
                    onChangeText={field.onChange}
                    onUnitSelected={picked =>
                      setValue('unitId', picked, { shouldDirty: true })
                    }
                    placeholder={t('labels.pcsKgEtc')}
                    error={fieldState.error?.message}
                    testID={shoppingListTestIDs.quantityEditUnit}
                  />
                )}
              />
            }
          />
        )}
      />
    </>
  );
};

export const QuantityEditSheet: React.FC<QuantityEditSheetProps> = ({
  visible,
  item,
  ...form
}) => {
  const open = visible && item !== null;
  const opening = useOpening(open, item);
  // The line now, or while closing the one it opened on. A new line seeds a
  // fresh form; a change to the same line, as a save lands, leaves what is
  // typed.
  const shown = item ?? opening?.payload;

  // No snap points: the sheet measures its own content, so the keyboard lift
  // seats it on the keyboard instead of stretching a fixed height up the
  // screen. `view`: a content-sized sheet takes no keyboard-aware scrollable.
  return (
    <Sheet
      headerFromContent
      visible={open}
      onDismiss={form.onClose}
      snapPoints={[]}
      enableDynamicSizing
    >
      {opening && shown ? (
        <QuantityEditForm
          key={`${opening.id}:${shown.id}`}
          item={shown}
          {...form}
        />
      ) : null}
    </Sheet>
  );
};
