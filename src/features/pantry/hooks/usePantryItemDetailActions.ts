import {
  isKeptFrozen,
  type PantryItem,
  type StackStorage,
} from '#entities/pantryItem/domain/pantryItem';
import { useState, useEffect } from 'react';
import { alertService } from '#services/alertService';
import { translateIn } from '#i18n';
import { errorService } from '#services/errorService';
import { toastService } from '#services/toastService';
import {
  useAddPantryItemToShoppingList,
  type StackToRestock,
} from '#features/pantry/hooks/useAddPantryItemToShoppingList';
import { useConvertExpiredToWaste } from '#features/pantry/hooks/mutations/useConvertExpiredToWaste';
import {
  useCorrectPackageSize,
  useUpdatePantryItem,
} from '#features/pantry/offline/pantryData';
import { useRecordPantryUsage } from '#features/pantry/hooks/mutations/useRecordPantryUsage';
import { isDueCheck, readExpiry } from '#domain/expiry';
import type { ExpiryKind } from '#domain/expiry';
import { useToday } from '#hooks/app/useToday';
import type { SettleStatus } from '#apollo/utils/settleMutation';
import { usePantryItemMutations } from '#features/pantry/hooks/mutations/usePantryItemMutations';
import {
  formatQuantityForDisplay,
  resolveQuantityNotation,
  unitLabel,
} from '#utils/formatQuantity';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { useFinishedFood } from '#features/pantry/hooks/useFinishedFood';
import { useBatchOpening } from '#features/pantry/hooks/useBatchOpening';
import { useBatchWaste } from '#features/pantry/hooks/useBatchWaste';
import type {
  PackageSizeCorrectionInput,
  StatedUse,
} from '#features/pantry/types';

const t = translateIn('pantry');

type PantryItemForActions =
  | (StackStorage &
      StackToRestock & {
        id: string;
        /**
         * The item's OWN pantry, from its row, authoritative whatever pantry
         * is selected: `selectedPantryId` starts null, and a deep link can land
         * here before it resolves.
         */
        pantryId?: string | null;
        quantity?: number | null;
        activeBatchCount?: number | null;
        expiresOn?: string | null;
        expiryKind?: ExpiryKind | null;
        wasPastDateWhenFrozen: PantryItem['wasPastDateWhenFrozen'];
      })
  | null
  | undefined;

export interface UsePantryItemDetailActionsParams {
  itemId: string;
  item: PantryItemForActions;
  selectedPantryId: string | null | undefined;
  selectedShoppingListId: string | null | undefined;
  goBack: () => void;
  onAddToShoppingListNeedsList: () => void;
}

type AddToListStatus = 'idle' | 'loading' | 'success' | 'error';

export interface UsePantryItemDetailActionsResult {
  addToListStatus: AddToListStatus;
  /** The batch whose package size is being corrected, if any. */
  correctingBatchId: string | null;
  setCorrectingBatchId: (batchId: string | null) => void;
  /** The batch a use is being taken from, if any. */
  usingBatchId: string | null;
  setUsingBatchId: (batchId: string | null) => void;
  handleConfirmBatchUse: (use: StatedUse) => Promise<SettleStatus | undefined>;
  /** The batch being thrown out from, if any. */
  wastingBatchId: string | null;
  setWastingBatchId: (batchId: string | null) => void;
  handleConfirmBatchWaste: ReturnType<
    typeof useBatchWaste
  >['confirmBatchWaste'];
  handleDelete: () => void;
  handleAddToShoppingList: () => Promise<void>;
  handleDiscardExpired: () => void;
  /** Clears the stack's date: no reminder, count or list includes it after. */
  handleStopTrackingDate: () => void;
  handleCorrectPackageSize: (
    input: PackageSizeCorrectionInput,
  ) => Promise<string | null>;
  /** Marks a part opened today, or asks how many of its pieces were. */
  handleOpenedToday: (batchId: string) => void;
  /** The batch whose opened pieces are being asked for, if any. */
  openingBatchId: string | null;
  setOpeningBatchId: (batchId: string | null) => void;
  handleConfirmOpened: ReturnType<typeof useBatchOpening>['openBatch'];
}

/**
 * Owns every user-action handler on the pantry-item detail screen plus the
 * modal-visibility state. Splitting this off the screen lets the screen be a
 * thin layout while the action logic gets its own focused test surface.
 */
export function usePantryItemDetailActions({
  itemId,
  item,
  selectedPantryId,
  selectedShoppingListId,
  goBack,
  onAddToShoppingListNeedsList,
}: UsePantryItemDetailActionsParams): UsePantryItemDetailActionsResult {
  const [addToListStatus, setAddToListStatus] =
    useState<AddToListStatus>('idle');
  const [correctingBatchId, setCorrectingBatchId] = useState<string | null>(
    null,
  );
  const [usingBatchId, setUsingBatchId] = useState<string | null>(null);
  const {
    wastingBatchId,
    setWastingBatchId,
    confirmBatchWaste: handleConfirmBatchWaste,
  } = useBatchWaste();

  useEffect(() => {
    if (addToListStatus !== 'success' && addToListStatus !== 'error') return;
    const timeout = setTimeout(() => setAddToListStatus('idle'), 3000);
    return () => clearTimeout(timeout);
  }, [addToListStatus]);

  // The item's OWN pantry drives the removal; '' makes it return early.
  const resolvedPantryId = item?.pantryId ?? selectedPantryId ?? null;

  const { removeItem } = usePantryItemMutations({
    pantryId: resolvedPantryId ?? '',
  });

  const { otherNamesOf, deletedWords } = useFinishedFood();

  const { addToList } = useAddPantryItemToShoppingList();

  const { convertExpiredPantryItemToWaste } = useConvertExpiredToWaste();
  const {
    openToday: handleOpenedToday,
    openingBatchId,
    setOpeningBatchId,
    openBatch: handleConfirmOpened,
  } = useBatchOpening(itemId);

  const { correctPackageSize } = useCorrectPackageSize();
  const { recordUsage } = useRecordPantryUsage();
  const { updatePantryItem } = useUpdatePantryItem();
  const today = useToday();

  const confirmDelete = () => {
    if (!resolvedPantryId) {
      // Neither source resolved: there is nothing to delete from. Say so rather
      // than dismissing the screen as though it worked.
      alertService.alert(t('labels.error'), t('errors.deleteItemFailed'));
      return;
    }
    const deleted = deletedWords(itemId);
    // Leaves at once, as the removal lands on the device before the API
    // answers. A refusal puts the row back in the list, and `removeItem` says so.
    goBack();
    void removeItem(itemId).then(
      isGone => {
        if (isGone && deleted) {
          toastService.success(deleted.title, { detail: deleted.detail });
        }
      },
      (error: unknown) => {
        errorService.reportError(error, {
          operation: 'PantryItemDetail.deleteItem',
        });
        alertService.alert(t('labels.error'), t('errors.deleteItemFailed'));
      },
    );
  };

  const handleDelete = () => {
    const name = item?.name;
    const others = otherNamesOf(itemId);
    alertService.alert(
      // Names what goes, so the confirmation can't be read against another item.
      name ? t('labels.deleteNamed', { name }) : t('labels.delete'),
      others
        ? t('deleteItem.takesOthers', { names: others })
        : t('deleteItem.takes'),
      destructiveConfirm(t('labels.delete'), confirmDelete),
    );
  };

  const handleAddToShoppingList = async () => {
    if (!item) return;

    if (!selectedShoppingListId) {
      onAddToShoppingListNeedsList();
      return;
    }

    if (addToListStatus === 'loading' || addToListStatus === 'success') {
      return;
    }

    setAddToListStatus('loading');

    const created = await addToList(selectedShoppingListId, item);
    if (created.failure) {
      alertService.alert(created.failure.title, created.failure.body);
    }
    setAddToListStatus(created.outcome === 'reverted' ? 'error' : 'success');
  };

  const handleDiscardExpired = () => {
    if (!item) return;

    const hasBatches = (item.activeBatchCount ?? 0) > 0;
    const reading = readExpiry(item.expiresOn, item.expiryKind, today);
    const dueCheck =
      reading !== null && (isDueCheck(reading) || isKeptFrozen(item));
    const notation = resolveQuantityNotation(item.unit?.isDisplayedAsFraction);
    const amount = {
      quantity: formatQuantityForDisplay(item.quantity, { notation }),
      unit: unitLabel(item.unit, { quantity: item.quantity, notation }),
    };
    const title = t(
      dueCheck
        ? 'pantryItemDetail.throwOutPassedTitle'
        : 'pantryItemDetail.throwOutExpiredTitle',
    );
    const body = hasBatches
      ? t(
          dueCheck
            ? 'pantryItemDetail.throwOutPassedBody'
            : 'pantryItemDetail.throwOutExpiredBody',
        )
      : t(
          dueCheck
            ? 'pantryItemDetail.throwOutPassedAmount'
            : 'pantryItemDetail.throwOutExpiredAmount',
          amount,
        );

    alertService.alert(
      title,
      body,
      destructiveConfirm(t('jobs.throwOut'), () => {
        void convertExpiredPantryItemToWaste(item.id);
      }),
    );
  };

  const handleStopTrackingDate = () => {
    if (!item) return;
    // It cannot be undone, and every package's date goes with it.
    alertService.alert(
      t('pantryItemDetail.stopTrackingDateTitle'),
      t('pantryItemDetail.stopTrackingDateBody'),
      destructiveConfirm(t('pantryItemDetail.stopTrackingDate'), () => {
        void updatePantryItem(item.id, { expiresOn: null });
      }),
    );
  };

  const handleCorrectPackageSize = async (
    input: PackageSizeCorrectionInput,
  ): Promise<string | null> => {
    if (!correctingBatchId) return null;
    return correctPackageSize(itemId, correctingBatchId, input);
  };

  // Taken from the batch picked, which the server never swaps for another. The
  // sheet closes as the use is sent; it resolves on the answer.
  const handleConfirmBatchUse = ({
    quantity,
    all,
    purpose,
    notes,
    usageUnitId,
    estimate,
  }: StatedUse): Promise<SettleStatus | undefined> => {
    if (!usingBatchId) return Promise.resolve(undefined);
    const settled = recordUsage({
      pantryItemId: itemId,
      quantity,
      all,
      usageUnitId,
      estimate,
      usage: { purpose, notes: notes || undefined },
      batchId: usingBatchId,
      fallback: t('errors.recordUsageFailedRetry'),
    });
    setUsingBatchId(null);
    return settled;
  };

  return {
    addToListStatus,
    correctingBatchId,
    setCorrectingBatchId,
    usingBatchId,
    setUsingBatchId,
    handleConfirmBatchUse,
    wastingBatchId,
    setWastingBatchId,
    handleConfirmBatchWaste,
    handleDelete,
    handleAddToShoppingList,
    handleDiscardExpired,
    handleStopTrackingDate,
    handleCorrectPackageSize,
    handleOpenedToday,
    openingBatchId,
    setOpeningBatchId,
    handleConfirmOpened,
  };
}
