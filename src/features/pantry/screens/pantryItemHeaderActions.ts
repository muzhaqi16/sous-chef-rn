import type { TranslateFn } from '#i18n';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { catalogTestIDs } from '#features/catalog/testIDs';
import type { PantryItemSheet } from '#features/pantry/components/PantryItemDetailSheets';
import type { UsePantryItemDetailActionsResult } from '#features/pantry/hooks/usePantryItemDetailActions';
import type { useStockCart } from '#features/pantry/hooks/useStockCart';
import type { PantryPermissions } from '#features/pantry/domain/pantryPermissions';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { solePackage, takesASize } from '#entities/pantryItem/domain/packages';
import { hasExpiredStock } from '#entities/pantryItem/domain/stackExpiry';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import type { PantryItemDetail } from '#entities/pantryItem/domain/pantryItemDetail';

interface PantryItemHeaderActionsOptions {
  item: Pick<
    PantryItemDetail,
    | 'quantity'
    | 'unit'
    | 'condition'
    | 'activeBatchCount'
    | 'earliestBatchExpiresOn'
    | 'expiresOn'
  >;
  batches: readonly PantryItemBatch[];
  today: string;
  permissions: PantryPermissions;
  /** Nothing was matched to the catalog, so there is no match to correct. */
  withoutAccount: boolean;
  actions: UsePantryItemDetailActionsResult;
  cart: Pick<ReturnType<typeof useStockCart>, 'refusal' | 'isAdding' | 'busy'>;
  onAddToList: () => void;
  onEdit: () => void;
  openSheet: (sheet: PantryItemSheet) => void;
  t: TranslateFn<'pantry'>;
}

/** The pantry item bar's actions, each offered only where the user may act. */
export function pantryItemHeaderActions({
  item,
  batches,
  today,
  permissions,
  withoutAccount,
  actions,
  cart,
  onAddToList,
  onEdit,
  openSheet,
  t,
}: PantryItemHeaderActionsOptions): HeaderAction[] {
  // Several parts each have their own menu, in "What you have".
  const sole = permissions.canEditItems ? solePackage(batches) : null;

  return [
    ...(permissions.canAddItems
      ? [
          {
            icon: 'cart-outline',
            accessibilityLabel: t('labels.addToShoppingList'),
            onPress: onAddToList,
            disabledReason: cart.refusal,
            loading: cart.isAdding || cart.busy,
            testID: pantryTestIDs.itemAddToListButton,
          } satisfies HeaderAction,
        ]
      : []),
    ...(permissions.canEditItems
      ? ([
          {
            icon: 'create-outline',
            accessibilityLabel: t('labels.edit'),
            onPress: onEdit,
            testID: pantryTestIDs.itemEditButton,
          },
          {
            icon: 'camera-outline',
            accessibilityLabel: t('a11y.changePhoto'),
            onPress: () => openSheet({ type: 'photo' }),
            testID: catalogTestIDs.entryPhotoChangeButton,
          },
        ] satisfies HeaderAction[])
      : []),
    ...(permissions.canEditItems && !withoutAccount
      ? ([
          {
            icon: 'swap-horizontal-outline',
            accessibilityLabel: t('relinkItem.action'),
            onPress: () => openSheet({ type: 'relink' }),
            testID: pantryTestIDs.itemRelinkButton,
          },
        ] satisfies HeaderAction[])
      : []),
    ...(sole && !sole.openedAt
      ? ([
          {
            icon: 'calendar-outline',
            accessibilityLabel: t('pantryItemDetail.openedToday'),
            onPress: () => actions.handleOpenedToday(sole.id),
            testID: pantryTestIDs.itemOpenedTodayButton,
          },
        ] satisfies HeaderAction[])
      : []),
    ...(sole && takesASize(sole, item.unit?.type)
      ? ([
          {
            icon: 'scale-outline',
            accessibilityLabel: t('correctWeight.title'),
            onPress: () => actions.setCorrectingBatchId(sole.id),
            testID: pantryTestIDs.itemCorrectSizeButton,
          },
        ] satisfies HeaderAction[])
      : []),
    ...(item.expiresOn && permissions.canEditItems
      ? ([
          {
            icon: 'calendar-clear-outline',
            accessibilityLabel: t('pantryItemDetail.stopTrackingDate'),
            onPress: actions.handleStopTrackingDate,
            testID: pantryTestIDs.itemStopTrackingDateButton,
          },
        ] satisfies HeaderAction[])
      : []),
    ...(permissions.canEditItems && hasExpiredStock(item, batches, today)
      ? ([
          {
            icon: 'close-circle-outline',
            accessibilityLabel: t('pantryItemDetail.throwOutPassedTitle'),
            onPress: actions.handleDiscardExpired,
            variant: 'error',
            testID: pantryTestIDs.itemDiscardButton,
          },
        ] satisfies HeaderAction[])
      : []),
    ...(permissions.canRemoveItems
      ? ([
          {
            icon: 'trash-outline',
            accessibilityLabel: t('labels.delete'),
            onPress: actions.handleDelete,
            variant: 'error',
            testID: pantryTestIDs.itemDeleteButton,
          },
        ] satisfies HeaderAction[])
      : []),
  ];
}
