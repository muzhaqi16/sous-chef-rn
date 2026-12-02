import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { readRowFragment } from '#replica/useRowFragment';
import { useRef, useState } from 'react';
import { useTranslation } from '#i18n';
import { useApolloClient } from '@apollo/client/react';
import { errorService } from '#services/errorService';
import type { SettleStatus } from '#apollo/utils/settleMutation';
import { dropRankedUnits } from '#features/pantry/cache/rankedUnits';
import {
  TopLevelErrorCode,
  UsagePurpose,
} from '#graphql/generated/schemaTypes';
import { Telemetry } from '#services/telemetry';
import type { StatedUse, StatedWaste } from '#features/pantry/types';
import { UsePantryItemActions_IdFragmentDoc } from './usePantryItemActions.generated';
import { toDateKey } from '#utils/dateUtils';
import { stockAmountOf, type RestockContents } from '#domain/stockAmount';
import { usePantryRestock } from '#features/pantry/hooks/usePantryRestock';
import {
  useRecordPantryUsage,
  type PantryUsage,
} from '#features/pantry/hooks/mutations/useRecordPantryUsage';
import { usePreferredCurrency } from '#domain/money';

interface UsePantryItemActionsOptions {
  pantryId: string | undefined;
  removeItem: (id: string) => Promise<void>;
  navigateTo: {
    pantryItem: (params: { itemId: string }) => void;
  };
}

// One modal at a time, holding only the id: the modal reads the item through
// `useFragment`, so a write to it shows in the open modal.
type ModalType = 'consume' | 'waste' | 'restock';
type ActiveModal =
  | { type: null }
  | { type: ModalType; itemId: string; reason?: string };

const CLOSED_MODAL: ActiveModal = { type: null };

export function usePantryItemActions({
  pantryId,
  removeItem,
  navigateTo,
}: UsePantryItemActionsOptions) {
  const { t } = useTranslation();
  const client = useApolloClient();
  const { restock } = usePantryRestock(pantryId);
  // Single state for all modals — only one can be open at a time
  const [activeModal, setActiveModal] = useState<ActiveModal>(CLOSED_MODAL);

  // The opening a use was last sent from: a second confirm of it is the same
  // use, while the sheet opened again on the same stack is a new one.
  const usedFrom = useRef<ActiveModal>(CLOSED_MODAL);

  const closeModal = () => setActiveModal(CLOSED_MODAL);

  const refetchRankedUnits = () => dropRankedUnits(client.cache);

  const { recordUsage: sendUsage } = useRecordPantryUsage();
  // A typed cost is in the account's currency, as the form shows it.
  const currency = usePreferredCurrency();
  const inCurrency = (amount: number | undefined) =>
    amount === undefined ? undefined : { amount, currencyCode: currency };

  /**
   * Consume and waste are one usage write; `purpose` tells them apart. The
   * sheet closes as the use is sent, since the stack it reads already holds
   * it; a refusal puts the stock back and says why. Resolves on the answer.
   */
  const recordUsage = (
    modal: Exclude<ModalType, 'restock'>,
    usage: Omit<PantryUsage, 'pantryItemId'>,
  ): Promise<SettleStatus | undefined> => {
    if (activeModal.type !== modal || usedFrom.current === activeModal) {
      return Promise.resolve(undefined);
    }
    usedFrom.current = activeModal;
    const settled = sendUsage({ ...usage, pantryItemId: activeModal.itemId });
    closeModal();
    return settled;
  };

  const handleConfirmConsume = ({
    quantity,
    purpose,
    notes,
    usageUnitId,
  }: StatedUse) =>
    recordUsage('consume', {
      quantity,
      usageUnitId,
      usage: { purpose, notes: notes || undefined },
      fallback: t('errors.recordUsageFailedRetry'),
    });

  const handleConfirmWaste = ({
    quantity,
    wasteReason,
    isComposted,
    isRecycled,
    notes,
    usageUnitId,
  }: StatedWaste) =>
    recordUsage('waste', {
      quantity,
      usageUnitId,
      usage: {
        purpose: UsagePurpose.Waste,
        notes: notes || undefined,
        wasteReason,
        isComposted,
        isRecycled,
      },
      fallback: t('errors.recordWasteFailedRetry'),
    });

  // Handler to confirm restock
  const handleConfirmRestock = async (
    quantity: number,
    _quantityInput: string,
    notes: string,
    unitId?: string,
    costPerUnit?: number,
    totalCost?: number,
    expiresAt?: Date | null,
    contents: RestockContents | null = null,
  ): Promise<string | null> => {
    if (activeModal.type !== 'restock') return null;

    const { packageSize = null, ...stated } = contents ?? {};
    const settled = await restock(activeModal.itemId, {
      amount: stockAmountOf(quantity, {
        asPackages: packageSize !== null,
        packageSize,
        unitId,
      }),
      ...stated,
      notes: notes || undefined,
      costPerUnit: inCurrency(costPerUnit),
      totalCost: inCurrency(totalCost),
      expiresOn: expiresAt ? toDateKey(expiresAt) : null,
      present: contents ? 'none' : 'alert',
      on: { [TopLevelErrorCode.UnitInvalid]: refetchRankedUnits },
    });
    if (settled.status === 'rejected') {
      if (!contents) return null;
      // The size was stated, so a refusal of it is about its kind of unit.
      return settled.sizeRefusal === null
        ? t('errors.restockFailedRetry')
        : t('errors.field.packageSize');
    }

    closeModal();
    return null;
  };

  // Opens the modal only when the device holds the item.
  const hasItemInCache = (itemId: string): boolean => {
    const data = readRowFragment(client.cache, PANTRY_ITEM_TABLE, {
      fragment: UsePantryItemActions_IdFragmentDoc,
      fragmentName: 'usePantryItemActions_id',
      id: itemId,
    });
    return !!data?.id;
  };

  // Swipe actions: each opens its modal only when the cache holds the item.
  const opensModal = (type: ModalType) => (itemId: string) => {
    if (hasItemInCache(itemId)) setActiveModal({ type, itemId });
  };

  /** The restock form, asking for the amount for `reason`; false when it cannot open. */
  const openRestockAsking = (itemId: string, reason: string): boolean => {
    if (!hasItemInCache(itemId)) return false;
    setActiveModal({ type: 'restock', itemId, reason });
    return true;
  };

  // Handler to edit item (for swipe action)
  const handleEditItem = (itemId: string) => {
    navigateTo.pantryItem({ itemId });
  };

  // Handler to delete item (for swipe action)
  const handleDeleteItem = async (itemId: string) => {
    try {
      await removeItem(itemId);
      Telemetry.trackEvent('delete_pantry_item_success', { item_id: itemId });
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Error deleting pantry item:',
      });
    }
  };

  const modalState = (type: ModalType) => ({
    visible: activeModal.type === type,
    itemId: activeModal.type === type ? activeModal.itemId : null,
    close: closeModal,
  });

  return {
    // Modal states with close handlers
    consumeModal: modalState('consume'),
    wasteModal: modalState('waste'),
    restockModal: {
      ...modalState('restock'),
      reason: activeModal.type === 'restock' ? activeModal.reason : undefined,
    },

    // Confirmation handlers (for modal submit)
    handleConfirmConsume,
    handleConfirmWaste,
    handleConfirmRestock,

    // Swipe action handlers
    handleConsumeItem: opensModal('consume'),
    handleWasteItem: opensModal('waste'),
    handleRestockItem: opensModal('restock'),
    openRestockAsking,
    handleEditItem,
    handleDeleteItem,
  };
}
