import { useState } from 'react';
import {
  useForm,
  useWatch,
  type FieldPath,
  type FieldPathValue,
  type Resolver,
} from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { firstNonBlank } from '#domain/firstNonBlank';
import { stockLevels } from '#entities/pantryItem/domain/editedAmount';
import { storageStateSetBy } from '#entities/storageLocation/domain/storageLocation';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import type { StorageLocationOption } from '#features/catalog/hooks/useStorageLocationAutocomplete';
import {
  EMPTY_FORM_VALUES,
  editItemSchema,
  pantryItemFormValues,
  type PantryItemFormContext,
  type PantryItemFormValues,
} from '#features/pantry/utils/pantryItemFormConfig';
import { useSelectedHomeId, useSelectedPantryId } from '#store/useAppStore';
import { reportValidationErrors } from '#utils/validation/common';
import { usePantryItemFormData } from './usePantryItemFormData';
import { usePantryItemFormSubmit } from './usePantryItemFormSubmit';

interface PantryItemFormOptions {
  itemId: string;
  /** A save was refused over these fields, each of which says why. */
  onFieldsRefused: (fields: readonly string[]) => void;
}

/** A stack as its edit form holds it, and its save. */
export function usePantryItemForm({
  itemId,
  onFieldsRefused,
}: PantryItemFormOptions) {
  const {
    existingPantryItem: stack,
    packagesSeen,
    isUnconfirmed,
    currentPantryId,
    storageLocations,
    itemState,
    retry,
  } = usePantryItemFormData({
    itemId,
    selectedHomeId: useSelectedHomeId(),
    selectedPantryId: useSelectedPantryId(),
  });
  const { resolveUnitId } = useResolveUnit();
  const { unitNamedBy } = useHeldUnitResolver();

  const seeded = stack ? pantryItemFormValues(stack) : undefined;
  const {
    control,
    getValues,
    handleSubmit,
    formState: { errors, dirtyFields, isDirty, isSubmitted },
    setValue,
    setError,
    trigger,
  } = useForm<PantryItemFormValues, PantryItemFormContext>({
    resolver: yupResolver(editItemSchema) as Resolver<PantryItemFormValues>,
    // `values` lands in an effect that runs before this hook's own `useWatch`
    // subscribes, so an item cached at mount seeds the defaults too.
    defaultValues: seeded ?? EMPTY_FORM_VALUES,
    // Re-seeded in RHF's effect whenever the cached item changes; a `reset`
    // during render updates every mounted `Controller` mid-render, which React
    // refuses. A field the user has touched keeps what they typed.
    values: seeded,
    resetOptions: { keepDirtyValues: true },
    context: {
      minQuantity: seeded?.minQuantity,
      restockQuantity: seeded?.restockQuantity,
    },
  });
  const values = useWatch({ control });

  /** Writes a pick. Dirty, so a newer copy re-seeding the form keeps it. */
  const setField = <K extends FieldPath<PantryItemFormValues>>(
    field: K,
    value: FieldPathValue<PantryItemFormValues, K>,
  ) => {
    setValue(field, value, { shouldDirty: true });
  };

  const selectStorageLocation = (
    locationId: string | null,
    location: StorageLocationOption | null,
  ) => {
    setField('locationId', locationId ?? '');
    const kept = storageStateSetBy(location);
    if (kept) setField('storageState', kept);
  };

  const selectNetWeightUnit = (unitId: string | null) => {
    setField('netWeightUnitId', unitId ?? '');
    // The all-or-nothing rules read the id and report on the pair's fields.
    if (isSubmitted) void trigger(['netWeightUnit', 'netWeight']);
  };

  const setAlertLevel = (typed: string) => {
    setField('minQuantity', typed);
    // The stock-up rule reads this level and reports on its own field.
    if (isSubmitted) void trigger(['minQuantity', 'restockQuantity']);
  };

  const { handleSave, amountIn } = usePantryItemFormSubmit({
    itemId,
    currentPantryId,
    existingPantryItem: stack,
    packagesSeen,
    dirtyFields,
    resolveUnitId,
    reportFieldError: (field, message) => {
      onFieldsRefused([field]);
      setError(field, { type: 'server', message }, { shouldFocus: false });
    },
  });

  /** The unit the stock moves to; null as it stands, or with none to move. */
  const movesTo = (
    unitId: string | undefined,
    unitText: string | undefined,
  ) => {
    const unit = unitNamedBy(firstNonBlank(unitId) ?? null, unitText ?? '');
    const isMoved = !!stack?.heldQuantity && unit?.id !== seeded?.unitId;
    return unit && isMoved ? unit : null;
  };

  // The amount follows the unit: what there is in it, where the device can say.
  const selectUnit = (unitId: string | null) => {
    setField('unitId', unitId ?? '');
    const unit = movesTo(unitId ?? '', getValues('unit'));
    setValue('quantityInput', unit ? amountIn(unit.id) : '', {
      shouldDirty: true,
      shouldValidate: isSubmitted,
    });
  };

  const [saving, setSaving] = useState(false);
  /** `onSaved` runs once the save is applied or queued; a refusal keeps the form. */
  const save = async (onSaved: () => void) => {
    setSaving(true);
    await handleSubmit(
      typed => handleSave(typed, onSaved),
      refused => {
        onFieldsRefused(Object.keys(refused));
        reportValidationErrors(refused);
      },
    )();
    setSaving(false);
  };

  return {
    control,
    errors,
    isDirty,
    /** Current values, subscribed: for display, not for field wiring. */
    values,
    /** Null until it is read. */
    stack,
    isUnconfirmed,
    itemState,
    retry,
    storageLocations,
    /** The unit the stock is moving to, which asks how many there are in it. */
    movesTo: movesTo(values.unitId, values.unit),
    /** The unit the low-stock levels are asked in. */
    levelUnit: stack ? stockLevels(stack).unit : null,
    setField,
    selectStorageLocation,
    selectNetWeightUnit,
    selectUnit,
    setAlertLevel,
    saving,
    save,
  };
}
