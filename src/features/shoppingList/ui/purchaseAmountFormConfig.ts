import { object, type ObjectSchema } from 'yup';
import {
  lazyMessage,
  optionalMoneyRule,
  positiveDecimalRule,
  quantityCapMessage,
  withinQuantityCap,
} from '#utils/validation/common';

export interface PurchaseAmountFormValues {
  quantity: string;
  /** What the receipt line says for the whole quantity; blank is unknown. */
  totalPaid: string;
}

export const purchaseAmountSchema: ObjectSchema<PurchaseAmountFormValues> =
  object({
    // An empty or unreadable field is refused, never read as zero: a purchase
    // at quantity 0 would record the total undivided.
    quantity: positiveDecimalRule(
      lazyMessage('purchaseAmountSheet.quantityRequired'),
    ).test('quantity-cap', quantityCapMessage, withinQuantityCap),
    totalPaid: optionalMoneyRule(lazyMessage('errors.invalidAmountPaid')),
  });
