import { useState } from 'react';
import type { SheetLine } from '#entities/shoppingList/domain/listLine';
import { useTranslation } from '#i18n';
import { firstNonBlank } from '#domain/firstNonBlank';
import { unitPriceFromTotal } from '#entities/shoppingList/domain/purchasePrice';
import type {
  PurchaseAmounts,
  PurchaseStore,
} from '#entities/shoppingList/domain/purchase';
import { unitLabel } from '#utils/formatQuantity';
import { useListedLine } from '#entities/shoppingList/shoppingListData';

export interface PurchaseAmountItem {
  id: string;
  itemName: string;
  requestedQuantity: number;
  unitName: string | null;
  /** PER UNIT estimate; the sheet multiplies it out to seed the total input. */
  estimatedPrice: number | null;
}

export interface UsePurchaseAmountModalOptions {
  /** Fallback lookup for the initial open, before the device holds the row. */
  items: readonly SheetLine[];
  /** Owned by `usePurchaseListLine`; this hook never runs the mutation. */
  recordPurchase: (
    itemId: string,
    amounts: PurchaseAmounts,
  ) => Promise<boolean>;
}

export interface UsePurchaseAmountModalResult {
  visible: boolean;
  selectedItem: PurchaseAmountItem | null;
  isLoading: boolean;
  openForItem: (itemId: string) => void;
  close: () => void;
  /** Takes the TOTAL paid, not the per-unit price. */
  confirm: (
    quantity: number,
    totalPrice: number | null,
    picked: PurchaseStore | null,
  ) => Promise<void>;
}

/**
 * Opens pre-filled when an unpurchased item is marked purchased; Cancel leaves
 * the item unpurchased. Only the line's id is held in state — the live item is
 * read from its row, so updates reach the open sheet.
 */
export function usePurchaseAmountModal(
  options: UsePurchaseAmountModalOptions,
): UsePurchaseAmountModalResult {
  const { items, recordPurchase } = options;
  const { t } = useTranslation('shoppingList');

  const [visible, setVisible] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const liveItem = useListedLine(selectedItemId);

  // The `items` snapshot covers the initial open before the device holds the
  // row; it carries no estimate, so that path shows none until the row arrives.
  const fallbackItem = selectedItemId
    ? items.find(i => i.id === selectedItemId) ?? null
    : null;
  // In the list's currency, which the sheet shows the price in.
  const liveEstimatedPrice = liveItem?.priceEstimate.estimated?.amount ?? null;
  const selectedItemRaw = liveItem
    ? {
        id: liveItem.id,
        itemName: liveItem.itemName,
        quantity: liveItem.quantity,
        unit: liveItem.unit,
        unitLabel: liveItem.unitLabel,
      }
    : fallbackItem;

  const selectedItem: PurchaseAmountItem | null = selectedItemRaw
    ? {
        id: selectedItemRaw.id,
        itemName: firstNonBlank(selectedItemRaw.itemName) ?? t('labels.item'),
        requestedQuantity: selectedItemRaw.quantity ?? 1,
        unitName:
          firstNonBlank(
            unitLabel(selectedItemRaw.unit),
            selectedItemRaw.unitLabel,
          ) ?? null,
        estimatedPrice: liveEstimatedPrice,
      }
    : null;

  const openForItem = (itemId: string) => {
    const item = items.find(i => i.id === itemId);
    if (item) {
      setSelectedItemId(item.id);
      setVisible(true);
    }
  };

  const close = () => {
    setVisible(false);
    setSelectedItemId(null);
  };

  const confirm = async (
    quantity: number,
    totalPrice: number | null,
    picked: PurchaseStore | null,
  ) => {
    if (!selectedItem) return;

    setIsLoading(true);
    const recorded = await recordPurchase(selectedItem.id, {
      purchasedQuantity: quantity,
      // The sheet collects what the receipt says; the API stores per unit.
      purchasedPrice: unitPriceFromTotal(totalPrice, quantity),
      picked,
    });
    setIsLoading(false);

    // A refusal was reported by the write; the sheet keeps what was typed.
    if (recorded) close();
  };

  return { visible, selectedItem, isLoading, openForItem, close, confirm };
}
