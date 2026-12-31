import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type { StackWithUnit } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItemBatches } from '#entities/pantryItem/pantryItemData';
import { useUnitIndex } from '#entities/unit/unitData';
import { useResolveUnit } from '#features/catalog/hooks/useResolveUnit';
import { lastPurchaseOf } from '#features/pantry/domain/lastPurchase';
import { countsOwnPackages } from '#features/pantry/domain/restock';
import type {
  PantryActionSharedState,
  StatedRestock,
} from '#features/pantry/types';
import { statedRestock } from '#features/pantry/utils/restockAmounts';
import {
  restockDefaults,
  restockSchema,
  type RestockFormContext,
  type RestockFormValues,
} from '#features/pantry/utils/restockFormConfig';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { unitLabel } from '#utils/formatQuantity';
import { reportValidationErrors } from '#utils/validation/common';

interface RestockFormOptions {
  shared: PantryActionSharedState;
  /** Null until it is read. */
  stack: StackWithUnit | null;
  onDone: () => void;
  /** Resolves to why the size was refused, which its field says; null once taken. */
  onConfirm: (stated: StatedRestock) => Promise<string | null>;
}

/** What was bought of a stack, and its save. */
export function useRestockForm({
  shared,
  stack,
  onDone,
  onConfirm,
}: RestockFormOptions) {
  const asksCost = useBudgetAndPricesEnabled();
  const units = useUnitIndex();
  const { unitToAdopt } = useResolveUnit();
  const last = lastPurchaseOf(usePantryItemBatches(stack?.id ?? null));
  const [askingSize, setAskingSize] = useState(false);
  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    setError,
    formState: { isDirty },
  } = useForm<RestockFormValues, RestockFormContext>({
    resolver: yupResolver(restockSchema),
    defaultValues: restockDefaults,
    context: {
      countsPackages: countsOwnPackages(shared.selectedUnitInfo),
      wholeOne: shared.wholeOne,
    },
  });

  // A size differs by its figure: the unit is the one the stack is sized in.
  const askSize = () => {
    const unit = stack?.portionUnit ?? stack?.netWeightUnit;
    if (unit) {
      setValue('sizeUnitDisplay', unitLabel(unit));
      setValue('sizeUnitId', unit.id);
      setValue('sizeUnitType', unit.type);
    }
    setAskingSize(true);
  };

  // A size unit typed and not picked goes as the unit it names; the API is
  // asked for a spelling the device does not hold.
  const adoptTypedSizeUnit = async () => {
    const typed = getValues();
    const sizeUnit = await unitToAdopt(typed.sizeUnitDisplay, typed.sizeUnitId);
    if (!sizeUnit) return;
    setValue('sizeUnitId', sizeUnit.id);
    setValue('sizeUnitType', sizeUnit.type);
    setValue('sizeUnitDisplay', sizeUnit.label);
  };

  const submit = handleSubmit(async values => {
    const stated = statedRestock(values, { shared, units, asksCost, last });
    if (!stated) return;
    const answer = onConfirm(stated);
    if (!stated.contents) {
      onDone();
      await answer;
      return;
    }
    // Done on success; a refusal stays to say why on the field.
    const refusal = await answer;
    if (refusal !== null) {
      setError('sizeInput', { type: 'server', message: refusal });
    }
  }, reportValidationErrors);

  return {
    control,
    getValues,
    isDirty,
    /** The last purchase, if any; undefined where prices are off. */
    last: asksCost ? last : undefined,
    askingSize,
    askSize,
    save: () => adoptTypedSizeUnit().then(() => submit()),
  };
}
