import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { currentReading, type UnitType } from '#domain/measure';
import {
  usePantryItem,
  usePantryItemBatch,
} from '#entities/pantryItem/pantryItemData';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import type { PackageSizeCorrectionInput } from '#features/pantry/types';
import {
  correctWeightDefaults,
  correctWeightSchema,
  correctWeightValues,
  isFirstStated,
  packageHolds,
  parseWeight,
  type CorrectWeightFormValues,
} from '#features/pantry/utils/correctWeightFormConfig';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useTranslation } from '#i18n';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { formatNetWeightDisplay, formatReading } from '#utils/formatQuantity';
import { reportValidationErrors } from '#utils/validation/common';

interface CorrectSizeFormOptions {
  pantryItemId: string;
  batchId: string;
  onDone: () => void;
  /** Resolves null once it stands; a refusal's reason, which its field says. */
  onConfirm: (input: PackageSizeCorrectionInput) => Promise<string | null>;
}

/** A correction of what a batch's package holds, and its save. */
export function useCorrectSizeForm({
  pantryItemId,
  batchId,
  onDone,
  onConfirm,
}: CorrectSizeFormOptions) {
  const { t } = useTranslation('pantry');
  const stack = usePantryItem(pantryItemId);
  const batch = usePantryItemBatch(batchId);
  const readingSystem = useReadingSystem();
  const {
    control,
    handleSubmit,
    setValue,
    setError,
    getValues,
    trigger,
    formState: { isDirty, isSubmitted },
  } = useForm<CorrectWeightFormValues>({
    resolver: yupResolver(correctWeightSchema),
    defaultValues:
      stack && batch
        ? correctWeightValues(stack, batch)
        : correctWeightDefaults(),
  });
  const isFirst = useWatch({ control, name: 'isFirst' });

  const takeUnit = (unitId: string | null, unitType: UnitType | null) => {
    setValue('selectedUnitId', unitId, { shouldDirty: true });
    setValue('selectedUnitType', unitType);
    setValue(
      'isFirst',
      !!stack && !!batch && isFirstStated(stack, batch, unitId, unitType),
    );
    // The reason rule reads `isFirst`.
    if (isSubmitted) void trigger('reason');
  };
  // A unit typed and not picked goes as the unit it names: a held one as it is
  // typed, else one the API names on confirm.
  const { pickedOrHeld } = useHeldUnitResolver();
  const { unitToAdopt } = useResolveUnit();
  const selectUnit = (
    unitId: string | null,
    unitName: string | null,
    unitType?: UnitType | null,
  ) => {
    const named = pickedOrHeld(unitId, unitType, getValues('unitDisplay'));
    takeUnit(named.id, named.type);
    if (unitName) setValue('unitDisplay', unitName, { shouldDirty: true });
  };
  const adoptTypedUnit = async () => {
    const typed = getValues();
    const unit = await unitToAdopt(typed.unitDisplay, typed.selectedUnitId);
    if (!unit) return;
    takeUnit(unit.id, unit.type);
    setValue('unitDisplay', unit.label);
  };

  const [saving, setSaving] = useState(false);
  // Reaching here means the schema passed; a refusal renders under its field.
  // A unit is the one its text names, never the size's earlier one.
  const submit = handleSubmit(async values => {
    const unitId = values.selectedUnitId;
    if (!unitId) {
      setError('unitDisplay', { message: t('packageSize.unitRequired') });
      return;
    }
    setSaving(true);
    const refused = await onConfirm({
      amount: parseWeight(values),
      unitId,
      unitType: values.selectedUnitType,
      reason: values.reason.trim(),
    });
    setSaving(false);
    if (refused) {
      setError('weightInput', { type: 'server', message: refused });
      return;
    }
    onDone();
  }, reportValidationErrors);

  const holds = stack && batch ? packageHolds(stack, batch) : null;
  const weightUnitId = holds?.weightUnit?.id;
  const sizeReading = currentReading(
    batch?.packageSize,
    { value: batch?.netWeight, unitId: weightUnitId },
    readingSystem,
  );
  const remainingReading = currentReading(
    batch?.remaining,
    { value: batch?.remainingNetWeight, unitId: weightUnitId },
    readingSystem,
  );

  return {
    control,
    isDirty,
    /** Null until the stack and its batch are read. */
    held: stack &&
      holds && {
        name: stack.name,
        size: sizeReading
          ? formatReading(sizeReading)
          : formatNetWeightDisplay(holds.amount, holds.unit),
        remaining: remainingReading
          ? formatReading(remainingReading)
          : formatNetWeightDisplay(batch?.remainingNetWeight, holds.weightUnit),
      },
    /** A first size or count, which corrects nothing, so no reason is asked. */
    isFirst,
    selectUnit,
    saving,
    save: () =>
      executeWithLoadingState(adoptTypedUnit, setSaving).then(() => submit()),
  };
}
