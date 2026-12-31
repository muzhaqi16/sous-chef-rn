import { object, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { formatQuantityForInput } from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  optionalMoneyRule,
  quantityRule,
  withinQuantityCap,
} from '#utils/validation/common';

const t = translateIn('shoppingList');

export interface PurchaseAmountFormValues {
  quantity: string;
  /** What the receipt line says for the whole quantity; blank is unknown. */
  totalPaid: string;
}

export const purchaseAmountSchema: ObjectSchema<PurchaseAmountFormValues> =
  object({
    // An empty or unreadable field is refused, never read as zero: a purchase
    // at quantity 0 would record the total undivided.
    quantity: quantityRule(() => t('purchaseAmountSheet.quantityRequired')),
    totalPaid: optionalMoneyRule(() => t('errors.invalidAmountPaid')),
  });

/**
 * The form as it opens on the quantity asked for. The parsers read it back, so
 * it carries the device's separator: a period reads as grouping on a comma
 * device.
 */
export const purchaseAmountValues = (
  requestedQuantity: number,
): PurchaseAmountFormValues => ({
  quantity: formatQuantityForInput(requestedQuantity),
  totalPaid: '',
});

/** A quantity the form accepts, or null while it holds none. */
export const usableQuantity = (input: string): number | null => {
  const quantity = parseFractionalInput(input);
  return quantity !== null && quantity > 0 && withinQuantityCap(input)
    ? quantity
    : null;
};
