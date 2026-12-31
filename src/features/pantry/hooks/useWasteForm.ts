import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type {
  PantryActionSharedState,
  StatedWaste,
} from '#features/pantry/types';
import { deductionCap } from '#features/pantry/utils/judgeDeduction';
import {
  untypedAmount,
  wasteDefaults,
  wasteSchema,
  type WasteFormValues,
} from '#features/pantry/utils/wasteFormConfig';
import { reportValidationErrors } from '#utils/validation/common';
import { useDeduction } from './useDeduction';

interface WasteFormOptions {
  shared: PantryActionSharedState;
  /** Taken from one batch, where all it holds is the batch thrown out. */
  fromBatch: boolean;
  /** The caller closes the sheet as the waste is sent; resolves on the answer. */
  onConfirm: (waste: StatedWaste) => Promise<unknown>;
}

/** What was thrown out of a stack, and its save. */
export function useWasteForm({
  shared,
  fromBatch,
  onConfirm,
}: WasteFormOptions) {
  const { stock, take } = useDeduction(shared, { verb: 'waste', fromBatch });
  const {
    control,
    handleSubmit,
    trigger,
    formState: { isDirty, isSubmitted },
  } = useForm<WasteFormValues>({
    resolver: yupResolver(wasteSchema),
    defaultValues: wasteDefaults,
    context: { shared: stock },
  });
  // A refusal shown stays true to the stock: a conversion landing or the stock
  // moving checks the amount again.
  const cap = deductionCap(stock);
  useEffect(() => {
    if (isSubmitted) void trigger('amountInput');
  }, [cap, isSubmitted, trigger]);

  const submit = handleSubmit(async ({ amountInput, givenBy, ...why }) => {
    const taken = take(amountInput ?? untypedAmount(shared), givenBy);
    if (taken) await onConfirm({ ...taken, ...why });
  }, reportValidationErrors);

  return {
    control,
    isDirty,
    /** What the amount is read against. */
    stock,
    save: () => submit(),
  };
}
