import { pantryTestIDs } from '#features/pantry/testIDs';
import { pantrySwipeActions } from './pantrySwipeActions';
import React from 'react';
import { PantryRowCart } from './PantryRowCart';
import type { ListedRow } from '#components/organisms/SwipeRowList';
import type { TargetRect } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { useTranslation } from '#i18n';
import { BaseItemCard } from '#features/pantry/components/BaseItemCard/BaseItemCard';
import { CardLeftSlot } from '#features/pantry/components/BaseItemCard/CardLeftSlot';
import { CardContent } from '#features/pantry/components/BaseItemCard/CardContent';
import { CardRightSlot } from '#features/pantry/components/BaseItemCard/CardRightSlot';
import { StatusLine } from '#components/atoms/StatusLine';
import { usePantryActions, usePantryListValues } from './PantryActionsContext';
import { imageUrl } from '#domain/image';
import { useIsPendingSync } from '#hooks/offline/useIsPendingSync';
import { askToDelete } from '#features/pantry/hooks/finishedFood';
import { usePendingUses } from '#features/pantry/hooks/usePendingUses';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import { useToday } from '#hooks/app/useToday';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { usePreservedPantryItem } from '#entities/pantryItem/pantryItemData';
import { rowStatus } from '#features/pantry/utils/rowStatus';

interface PantryItemCardProps {
  pantryItemId: string;
  /** Where the row's cart is, for a tour that points at it. */
  onCartMeasure?: (rect: TargetRect) => void;
  /** Slides the row out as its delete is written, in a `SwipeRowList`. */
  onRemove?: ListedRow['onRemove'];
}

/**
 * Subscribes to its own stack's row, so the cell re-renders only when that row
 * changes. Display values are computed inline — the React Compiler memoizes
 * them, so no module-level cache is needed.
 */
export const PantryItemCard: React.FC<PantryItemCardProps> = ({
  pantryItemId,
  onCartMeasure,
  onRemove,
}) => {
  const { t } = useTranslation('pantry');
  const pantryItem = usePreservedPantryItem(pantryItemId);

  const { actions, swipeable } = usePantryActions();
  const { readingSystem, cartRefusal } = usePantryListValues();

  // BEFORE the early return: a hook after it is conditional, which bails the
  // whole component out of the React Compiler.
  const isPendingSync = useIsPendingSync(pantryItemId);
  const pendingUses = usePendingUses(pantryItemId, isPendingSync);
  const today = useToday();

  if (!pantryItem) return null;

  const id = pantryItem.id;
  const name = pantryItem.name;
  const photoUrl = imageUrl(pantryItem.image);

  const { status, freezeTip, isOutOfStock, canVouch } = rowStatus(
    pantryItem,
    { today, isPending: isPendingSync, pendingUses },
    t,
  );

  const quantity = formatAmountLeft(pantryItem, readingSystem);
  // Custom names only; the default locations are the filter tabs.
  const location = pantryItem.storageLocationName;
  // Each of the row's four text slots has ONE owner, and an absent value leaves
  // its slot empty rather than letting another value move in. Amounts and
  // breakdowns belong to the detail screen.
  const rightSecondary = location ?? undefined;

  const leftElement = (
    <CardLeftSlot imageUrl={photoUrl} testID={pantryTestIDs.itemPhoto(id)} />
  );

  const {
    onItemEdit,
    onItemDelete,
    onItemConsume,
    onItemWaste,
    onItemRestock,
    onItemFixCount,
    onItemFreeze,
    onItemStillGood,
    onItemAddToList,
  } = actions;
  const remove = onItemDelete ? () => onItemDelete(id) : undefined;
  const swipe = pantrySwipeActions({
    onFreeze: freezeTip && onItemFreeze ? () => onItemFreeze(id) : undefined,
    onStillGood:
      canVouch && onItemStillGood ? () => onItemStillGood(id) : undefined,
    onConsume:
      !isOutOfStock && onItemConsume ? () => onItemConsume(id) : undefined,
    onWaste: !isOutOfStock && onItemWaste ? () => onItemWaste(id) : undefined,
    onRestock: onItemRestock ? () => onItemRestock(id) : undefined,
    onFixCount:
      isOutOfStock && onItemFixCount ? () => onItemFixCount(id) : undefined,
    onEdit: onItemEdit ? () => onItemEdit(id) : undefined,
    onDelete:
      remove &&
      (() => askToDelete(id, () => (onRemove ? onRemove(remove) : remove()))),
    t,
  });

  return (
    <BaseItemCard
      itemId={id}
      accessibilityLabel={accessibilityLabelOf(
        name,
        status?.text,
        freezeTip,
        quantity,
        rightSecondary,
      )}
      onPress={() => actions.onItemPress(id)}
      leftActions={swipe.left}
      rightActions={swipe.right}
      onSwipeableWillOpen={swipeable.onSwipeableWillOpen}
      leftThreshold={80}
      rightThreshold={80}
      testID={pantryTestIDs.item(id)}
      leftElement={leftElement}
      rightElement={
        <CardRightSlot
          // Keyed by item id, matching the row's own `pantry-item-${id}` and
          // shopping list's `shopping-list-item-${itemId}-quantity`.
          testID={pantryTestIDs.itemQuantity(id)}
          primary={quantity ?? undefined}
          secondary={rightSecondary}
        />
      }
      trailingActions={
        onItemAddToList ? (
          <PantryRowCart
            onPress={() => onItemAddToList(pantryItem)}
            disabledReason={cartRefusal}
            onMeasure={onCartMeasure}
          />
        ) : undefined
      }
    >
      <CardContent
        title={name}
        subtitle={
          status ? (
            <>
              <StatusLine
                tone={status.tone}
                testID={pantryTestIDs.itemStatus(id)}
              >
                {status.text}
              </StatusLine>
              {freezeTip ? (
                <StatusLine tone="neutral">{freezeTip}</StatusLine>
              ) : null}
            </>
          ) : undefined
        }
      />
    </BaseItemCard>
  );
};
