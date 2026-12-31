import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type {
  PantryActionSharedState,
  StatedUse,
} from '#features/pantry/types';
import {
  consumeDefaults,
  consumeSchema,
  untypedQuantity,
  type ConsumeFormValues,
} from '#features/pantry/utils/consumeFormConfig';
import { deductionCap } from '#features/pantry/utils/judgeDeduction';
import { reportValidationErrors } from '#utils/validation/common';
import { useDeduction } from './useDeduction';

interface ConsumeFormOptions {
  shared: PantryActionSharedState;
  /** Taken from one batch, not from the stack. */
  fromBatch: boolean;
  /** The caller closes the sheet as the use is sent; resolves on the answer. */
  onConfirm: (use: StatedUse) => Promise<unknown>;
}

/** What was used of a stack, and its save. */
export function useConsumeForm({
  shared,
  fromBatch,
  onConfirm,
}: ConsumeFormOptions) {
  const { stock, take } = useDeduction(shared, { verb: 'consume', fromBatch });
  const {
    control,
    handleSubmit,
    trigger,
    formState: { isDirty, isSubmitted },
  } = useForm<ConsumeFormValues>({
    resolver: yupResolver(consumeSchema),
    defaultValues: consumeDefaults,
    context: { shared: stock },
  });
  // A refusal shown stays true to the stock: a conversion landing or the stock
  // moving checks the amount again.
  const cap = deductionCap(stock);
  useEffect(() => {
    if (isSubmitted) void trigger('quantityInput');
  }, [cap, isSubmitted, trigger]);

  const submit = handleSubmit(
    async ({ quantityInput, givenBy, purpose, notes }) => {
      const taken = take(quantityInput ?? untypedQuantity(shared), givenBy);
      if (taken) await onConfirm({ ...taken, purpose, notes });
    },
    reportValidationErrors,
  );

  return {
    control,
    isDirty,
    /** What the amount is read against. */
    stock,
    save: () => submit(),
  };
}
