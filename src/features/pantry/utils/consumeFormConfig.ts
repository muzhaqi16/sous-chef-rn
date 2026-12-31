import { mixed, object, string, type ObjectSchema } from 'yup';
import {
  USAGE_PURPOSES,
  type UsagePurpose,
} from '#entities/pantryItem/domain/usage';
import { allHeld, heldToStock } from '#features/pantry/utils/judgeDeduction';
import { formatQuantityForInput } from '#utils/formatQuantity';
import type {
  AmountGivenBy,
  PantryActionSharedState,
} from '#features/pantry/types';

export interface ConsumeFormValues {
  /**
   * Null until typed: the amount then reads the default unit's step, or all
   * that is held where that is less, either of which can land after opening.
   */
  quantityInput: string | null;
  givenBy: AmountGivenBy;
  purpose: UsagePurpose;
  notes: string;
}

export const consumeDefaults: ConsumeFormValues = {
  quantityInput: null,
  givenBy: 'preset',
  purpose: 'GENERAL',
  notes: '',
};

/** The amount before one is typed. */
export const untypedQuantity = (shared: PantryActionSharedState) => {
  const step = shared.defaultUnitIncrement ?? 1;
  const all = allHeld(shared);
  return formatQuantityForInput(
    all !== null && all > 0 && all < step ? all : step,
  );
};

// The amount is held to the stock in `useForm`'s `context`.
export const consumeSchema: ObjectSchema<ConsumeFormValues> = object({
  quantityInput: heldToStock('consume', untypedQuantity),
  givenBy: mixed<AmountGivenBy>().defined(),
  purpose: mixed<UsagePurpose>().oneOf(USAGE_PURPOSES).defined(),
  notes: string().defined(),
});
