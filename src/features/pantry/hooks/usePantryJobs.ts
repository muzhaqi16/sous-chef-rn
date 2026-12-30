import { useRef, useState } from 'react';
import type { SettleStatus } from '#apollo/utils/settleMutation';
import { stockAmountOf } from '#domain/stockAmount';
import { holdsPantryItem } from '#entities/pantryItem/pantryItemData';
import {
  useRecordPantryUsage,
  type PantryUsage,
} from '#features/pantry/hooks/mutations/useRecordPantryUsage';
import { usePantryRestock } from '#features/pantry/hooks/usePantryRestock';
import { rereadRankedUnits } from '#features/pantry/offline/rankedUnits';
import { heldTrackingUnitOf } from '#features/pantry/offline/stackInputs';
import type {
  StatedRestock,
  StatedUse,
  StatedWaste,
} from '#features/pantry/types';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

// One modal at a time, holding only the id: the modal reads the item's row,
// so a write to it shows in the open modal.
type ModalType = 'consume' | 'waste' | 'restock';
type ActiveModal =
  | { type: null }
  | { type: ModalType; itemId: string; reason?: string };

const CLOSED_MODAL: ActiveModal = { type: null };

/**
 * The jobs a stack's sheets do (bought more, use, throw out), wherever they
 * are started from. Fix the count has a sheet of its own (`openFixCount`).
 */
export function usePantryJobs(pantryId: string | undefined) {
  const { t } = useTranslation('pantry');
  const { restock } = usePantryRestock(pantryId);
  // Single state for all modals — only one can be open at a time
  const [activeModal, setActiveModal] = useState<ActiveModal>(CLOSED_MODAL);

  // The opening a use was last sent from: a second confirm of it is the same
  // use, while the sheet opened again on the same stack is a new one.
  const usedFrom = useRef<ActiveModal>(CLOSED_MODAL);

  const closeModal = () => setActiveModal(CLOSED_MODAL);

  const { recordUsage: sendUsage } = useRecordPantryUsage();
  // A typed cost is in the account's currency, as the form shows it.
  const currency = usePreferredCurrency();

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
    all,
    purpose,
    notes,
    usageUnitId,
    estimate,
  }: StatedUse) =>
    recordUsage('consume', {
      quantity,
      all,
      usageUnitId,
      estimate,
      usage: { purpose, notes: notes || undefined },
      fallback: t('errors.recordUsageFailedRetry'),
    });

  const handleConfirmWaste = ({
    quantity,
    all,
    wasteReason,
    isComposted,
    isRecycled,
    notes,
    usageUnitId,
    estimate,
  }: StatedWaste) =>
    recordUsage('waste', {
      quantity,
      all,
      usageUnitId,
      estimate,
      usage: {
        purpose: 'WASTE',
        notes: notes || undefined,
        wasteReason,
        isComposted,
        isRecycled,
      },
      fallback: t('errors.recordWasteFailedRetry'),
    });

  // Handler to confirm restock
  const handleConfirmRestock = async ({
    quantity,
    unitId,
    contents,
    totalPaid,
    storeId,
    expiresOn,
    notes,
  }: StatedRestock): Promise<string | null> => {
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
      totalCost:
        totalPaid === null
          ? undefined
          : { amount: totalPaid, currencyCode: currency },
      storeId,
      expiresOn,
      present: contents ? 'none' : 'alert',
      on: {
        [TopLevelErrorCode.UnitInvalid]: () =>
          rereadRankedUnits(activeModal.itemId),
      },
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

  // Each opens its sheet only on a stack the device holds. One added by name
  // while offline has no unit yet, so no amount of it can be stated.
  const opensModal = (type: ModalType) => (itemId: string) => {
    if (!holdsPantryItem(itemId)) return;
    if (heldTrackingUnitOf(itemId)) setActiveModal({ type, itemId });
    else toastService.info(t('jobs.notSavedYet'));
  };

  /** The restock form, asking for the amount for `reason`; false when it cannot open. */
  const openRestockAsking = (itemId: string, reason: string): boolean => {
    if (!holdsPantryItem(itemId)) return false;
    setActiveModal({ type: 'restock', itemId, reason });
    return true;
  };

  const modalState = (type: ModalType) => ({
    visible: activeModal.type === type,
    itemId: activeModal.type === type ? activeModal.itemId : null,
    close: closeModal,
  });

  return {
    consumeModal: modalState('consume'),
    wasteModal: modalState('waste'),
    restockModal: {
      ...modalState('restock'),
      reason: activeModal.type === 'restock' ? activeModal.reason : undefined,
    },
    handleConfirmConsume,
    handleConfirmWaste,
    handleConfirmRestock,
    handleConsumeItem: opensModal('consume'),
    handleWasteItem: opensModal('waste'),
    handleRestockItem: opensModal('restock'),
    openRestockAsking,
  };
}

export type PantryJobs = ReturnType<typeof usePantryJobs>;
