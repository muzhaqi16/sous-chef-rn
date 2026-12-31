import { boolean, mixed, object, string, type ObjectSchema } from 'yup';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import { allHeld, heldToStock } from '#features/pantry/utils/judgeDeduction';
import {
  DEFAULT_WASTE_REASON,
  WASTE_REASON_OPTIONS,
} from '#features/pantry/utils/wasteReasons';
import {
  formatQuantityForInput,
  resolveQuantityNotation,
} from '#utils/formatQuantity';
import type {
  AmountGivenBy,
  PantryActionSharedState,
} from '#features/pantry/types';

export interface WasteFormValues {
  /** Null until typed: the amount then reads all that is held. */
  amountInput: string | null;
  givenBy: AmountGivenBy;
  wasteReason: WasteReason;
  isComposted: boolean;
  isRecycled: boolean;
  notes: string;
}

export const wasteDefaults: WasteFormValues = {
  amountInput: null,
  givenBy: 'preset',
  wasteReason: DEFAULT_WASTE_REASON,
  isComposted: false,
  isRecycled: false,
  notes: '',
};

/** The amount before one is typed: everything held, once the unit picked says it. */
export const untypedAmount = (shared: PantryActionSharedState) => {
  const all = allHeld(shared);
  return all === null
    ? ''
    : formatQuantityForInput(all, {
        notation: resolveQuantityNotation(
          shared.displayAsFractionOf(shared.activeUnitId),
        ),
      });
};

// The amount is held to the stock in `useForm`'s `context`.
export const wasteSchema: ObjectSchema<WasteFormValues> = object({
  amountInput: heldToStock('waste', untypedAmount),
  givenBy: mixed<AmountGivenBy>().defined(),
  wasteReason: mixed<WasteReason>()
    .oneOf(WASTE_REASON_OPTIONS.map(({ value }) => value))
    .defined(),
  isComposted: boolean().defined(),
  isRecycled: boolean().defined(),
  notes: string().defined(),
});
