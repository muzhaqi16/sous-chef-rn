import type { TranslateFn } from '#i18n';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { isDiscardedOn } from '#domain/expiry';
import { catalogTestIDs } from '#features/catalog/testIDs';
import type { PantryItemSheet } from '#features/pantry/components/PantryItemDetailSheets';
import type { UsePantryItemDetailActionsResult } from '#features/pantry/hooks/usePantryItemDetailActions';
import type { PantryPermissions } from '#features/pantry/domain/pantryPermissions';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { solePackage, takesASize } from '#entities/pantryItem/domain/packages';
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
  onEdit,
  openSheet,
  t,
}: PantryItemHeaderActionsOptions): HeaderAction[] {
  const isPast = (expiresOn: string | null) =>
    expiresOn !== null && isDiscardedOn(expiresOn, today);
  // The server discards the batches past their date and refuses where none is,
  // whatever the condition says; a stack holding none goes whole.
  const hasExpiredStock =
    item.activeBatchCount === 0 && batches.length === 0
      ? item.quantity > 0 &&
        (item.condition === 'EXPIRED' || isPast(item.expiresOn))
      : (item.quantity > 0 && isPast(item.earliestBatchExpiresOn)) ||
        batches.some(
          batch => batch.status === 'ACTIVE' && isPast(batch.expiresOn),
        );
  const added = actions.addToListStatus === 'success';
  // Several parts each have their own menu, in "What you have".
  const sole = permissions.canEditItems ? solePackage(batches) : null;

  return [
    ...(permissions.canAddItems
      ? [
          {
            icon: added ? 'cart' : 'cart-outline',
            accessibilityLabel: t('labels.addToShoppingList'),
            onPress: () => {
              void actions.handleAddToShoppingList();
            },
            variant: added ? 'success' : undefined,
            loading: actions.addToListStatus === 'loading',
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
    ...(hasExpiredStock && permissions.canEditItems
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
