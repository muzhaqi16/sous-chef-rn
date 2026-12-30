import { pantryTestIDs } from '#features/pantry/testIDs';
import { pantrySwipeActions } from './pantrySwipeActions';
import React from 'react';
import { PantryRowCart } from './PantryRowCart';
import type { TargetRect } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { useTranslation } from '#i18n';
import { BaseItemCard } from '#features/pantry/components/BaseItemCard/BaseItemCard';
import { CardLeftSlot } from '#features/pantry/components/BaseItemCard/CardLeftSlot';
import { CardContent } from '#features/pantry/components/BaseItemCard/CardContent';
import { CardRightSlot } from '#features/pantry/components/BaseItemCard/CardRightSlot';
import { StatusLine, type StatusTone } from '#components/atoms/StatusLine';
import {
  usePantryActions,
  usePantryReadingSystem,
} from './PantryActionsContext';
import { imageUrl } from '#domain/image';
import { useIsPendingSync } from '#hooks/offline/useIsPendingSync';
import { usePendingUses } from '#features/pantry/hooks/usePendingUses';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import {
  expiryAlert,
  expiryLabel,
  frozenDuration,
  readExpiry,
  isStillGoodDue,
  suggestedFreeze,
} from '#domain/expiry';
import { useToday } from '#hooks/app/useToday';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { isKeptFrozen } from '#entities/pantryItem/domain/pantryItem';
import { hasRunOut } from '#entities/pantryItem/domain/stockDisplay';
import { usePreservedPantryItem } from '#entities/pantryItem/pantryItemData';

interface PantryItemCardProps {
  pantryItemId: string;
  /** Where the row's cart is, for a tour that points at it. */
  onCartMeasure?: (rect: TargetRect) => void;
}

/**
 * Subscribes to its own stack's row, so the cell re-renders only when that row
 * changes. Display values are computed inline — the React Compiler memoizes
 * them, so no module-level cache is needed.
 */
export const PantryItemCard: React.FC<PantryItemCardProps> = ({
  pantryItemId,
  onCartMeasure,
}) => {
  const { t } = useTranslation('pantry');
  const pantryItem = usePreservedPantryItem(pantryItemId);

  const { actions, swipeable } = usePantryActions();
  const readingSystem = usePantryReadingSystem();

  // BEFORE the early return: a hook after it is conditional, which bails the
  // whole component out of the React Compiler.
  const isPendingSync = useIsPendingSync(pantryItemId);
  const pendingUses = usePendingUses(pantryItemId, isPendingSync);
  const today = useToday();

  if (!pantryItem) return null;

  const id = pantryItem.id;
  const name = pantryItem.name;
  const photoUrl = imageUrl(pantryItem.image);

  const isOutOfStock = hasRunOut(pantryItem);
  const expiry = readExpiry(
    pantryItem.expiresOn,
    pantryItem.expiryKind,
    today,
    isKeptFrozen(pantryItem),
  );
  const alert = expiryAlert(expiry);
  // A date the badge and the lists count shows, and a passed long-life
  // estimate asks for a check; any other date is noise on the list.
  const expiryStatus: { tone: StatusTone; text: string } | null =
    expiry && (alert || expiry.state === 'check')
      ? {
          tone: alert === 'danger' ? 'error' : alert ?? 'neutral',
          text: expiryLabel(expiry, t),
        }
      : null;

  const quantity = formatAmountLeft(pantryItem, readingSystem);
  // Custom names only; the default locations are the filter tabs.
  const location = pantryItem.storageLocationName;
  // Each of the row's four text slots has ONE owner, and an absent value leaves
  // its slot empty rather than letting another value move in. Amounts and
  // breakdowns belong to the detail screen.
  const rightSecondary = location ?? undefined;

  // ONE status per row, shown by its status line alone. An empty stack has
  // nothing left to expire, so it reads as out of stock whatever its date;
  // otherwise an alerting date outranks stock, and stock outranks a check.
  const isStockStatus = isOutOfStock || (!alert && pantryItem.isLowStock);

  const leftElement = (
    <CardLeftSlot imageUrl={photoUrl} testID={pantryTestIDs.itemPhoto(id)} />
  );

  const stockText = isOutOfStock
    ? t('pantryScreen.outOfStock')
    : t('pantryScreen.runningLow');
  // A use only the server can convert shows what was entered, never a guess.
  const status: { tone: StatusTone; text: string } | null = isPendingSync
    ? {
        tone: 'pending',
        text: pendingUses
          ? t('pantryScreen.pendingAmount', { amount: pendingUses })
          : t('status.syncing'),
      }
    : isStockStatus
    ? { tone: 'info', text: stockText }
    : expiryStatus;

  // Beside the expiry it answers, never beside another status.
  const freeze =
    status && status === expiryStatus
      ? suggestedFreeze(pantryItem, today)
      : null;
  const freezeTip = freeze
    ? t('freeze.suggestion', { duration: frozenDuration(freeze, today, t) })
    : null;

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
  const canVouch =
    !isOutOfStock &&
    !!expiry &&
    expiry.days < 0 &&
    isStillGoodDue(pantryItem, today);
  const swipe = pantrySwipeActions({
    onFreeze: freeze && onItemFreeze ? () => onItemFreeze(id) : undefined,
    onStillGood:
      canVouch && onItemStillGood ? () => onItemStillGood(id) : undefined,
    onConsume:
      !isOutOfStock && onItemConsume ? () => onItemConsume(id) : undefined,
    onWaste: !isOutOfStock && onItemWaste ? () => onItemWaste(id) : undefined,
    onRestock: onItemRestock ? () => onItemRestock(id) : undefined,
    onFixCount:
      isOutOfStock && onItemFixCount ? () => onItemFixCount(id) : undefined,
    onEdit: onItemEdit ? () => onItemEdit(id) : undefined,
    onDelete: onItemDelete ? () => onItemDelete(id) : undefined,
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
