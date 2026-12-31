import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import {
  shownUnitPrice,
  totalFromUnitPrice,
  unitPriceFromTotal,
} from '#entities/shoppingList/domain/purchasePrice';
import {
  purchaseAmountSchema,
  purchaseAmountValues,
  usableQuantity,
} from '#features/shoppingList/utils/purchaseAmountFormConfig';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useCurrencyDecimals } from '#hooks/settings/useMoney';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  parseMoneyInput,
  reportValidationErrors,
} from '#utils/validation/common';

interface PurchaseAmountFormOptions {
  /** `estimatedPrice` is per unit. */
  item: { requestedQuantity: number; estimatedPrice: number | null };
  /** The code the list records a price in; null names none. */
  currency: string | null;
  /** Where the item is bought unless another store is picked for it. */
  store: PurchaseStore | null;
  /** What a typed price per unit means, if anything. */
  describePrice?: (unitPrice: number) => string | null;
  /** `totalPrice` is for the whole quantity; `picked` is this item's own store. */
  onConfirm: (
    quantity: number,
    totalPrice: number | null,
    picked: PurchaseStore | null,
  ) => void;
}

/** What was bought of a line and what it cost, on the requested quantity and no price. */
export function usePurchaseAmountForm({
  item,
  currency,
  store,
  describePrice,
  onConfirm,
}: PurchaseAmountFormOptions) {
  const { control, handleSubmit, formState } = useForm({
    resolver: yupResolver(purchaseAmountSchema),
    defaultValues: purchaseAmountValues(item.requestedQuantity),
  });
  const [picked, setPicked] = useState<PurchaseStore | null>(null);

  // The estimate is the field's hint, never its value: confirmed unread, it
  // would record a guess as the price paid, which the API never counts. With
  // prices off no price is suggested at all.
  const showPrices = useBudgetAndPricesEnabled();
  const decimalsOf = useCurrencyDecimals();
  const estimatedTotal = showPrices
    ? totalFromUnitPrice(
        item.estimatedPrice,
        item.requestedQuantity,
        currency ? decimalsOf(currency) : undefined,
      )
    : null;

  const [quantityInput, priceInput] = useWatch({
    control,
    name: ['quantity', 'totalPaid'],
  });
  const quantity = usableQuantity(quantityInput);
  const total = parseMoneyInput(priceInput);
  const priceNote =
    showPrices && describePrice && quantity != null && total != null
      ? describePrice(unitPriceFromTotal(total, quantity) ?? total)
      : null;

  const submit = handleSubmit(values => {
    const bought = parseFractionalInput(values.quantity);
    if (bought === null) return;
    onConfirm(bought, parseMoneyInput(values.totalPaid) ?? null, picked);
  }, reportValidationErrors);

  return {
    control,
    hasInput: formState.isDirty || picked !== null,
    showPrices,
    estimatedTotal,
    /** The typed total split per unit; null where it is the total. */
    perUnitPrice: shownUnitPrice(total, quantity),
    priceNote,
    boughtAt: picked ?? store,
    pickStore: setPicked,
    confirm: () => submit(),
  };
}
