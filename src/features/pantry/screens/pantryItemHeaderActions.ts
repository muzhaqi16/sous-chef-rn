import type { TranslateFn } from '#i18n';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { isDiscardedOn } from '#domain/expiry';
import { catalogTestIDs } from '#features/catalog/testIDs';
import type { PantryItemSheet } from '#features/pantry/components/PantryItemDetailSheets';
import type { UsePantryItemDetailActionsResult } from '#features/pantry/hooks/usePantryItemDetailActions';
import type { PantryPermissions } from '#features/pantry/domain/pantryPermissions';
import { pantryTestIDs } from '#features/pantry/testIDs';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import type { PantryItemDetail } from '#entities/pantryItem/domain/pantryItemDetail';
import { openFixCount } from '#store/accessors';

interface PantryItemHeaderActionsOptions {
  item: Pick<
    PantryItemDetail,
    'id' | 'quantity' | 'condition' | 'earliestBatchExpiresOn' | 'expiresOn'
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
  // The EXPIRED flag can land a day late east of UTC, so the date decides too:
  // the batches' dates, since the server discards only batches past theirs.
  const hasExpiredBatches =
    (item.quantity > 0 &&
      (item.condition === 'EXPIRED' ||
        (!!item.earliestBatchExpiresOn &&
          isDiscardedOn(item.earliestBatchExpiresOn, today)))) ||
    batches.some(
      batch =>
        batch.status === 'ACTIVE' &&
        !!batch.expiresOn &&
        isDiscardedOn(batch.expiresOn, today),
    );
  const added = actions.addToListStatus === 'success';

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
            icon: 'swap-vertical-outline',
            accessibilityLabel: t('stockCount.title'),
            onPress: () => openFixCount(item.id),
            testID: pantryTestIDs.itemCountButton,
          },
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
    ...(hasExpiredBatches && permissions.canEditItems
      ? ([
          {
            icon: 'close-circle-outline',
            accessibilityLabel: t('labels.discard'),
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
