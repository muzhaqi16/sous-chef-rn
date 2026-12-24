import {
  deleteAction,
  editAction,
} from '#components/organisms/SwipeableItem/commonActions';
import type { TranslateFn } from '#i18n';
import type { SwipeAction } from '#components/organisms/SwipeableItem/types';

/**
 * The pantry's swipe vocabulary — left: freeze (a row that
 * suggests it) or still good (one past its date) / consume / waste / restock, right:
 * edit / delete. Domain verbs belong to the feature, not the kit's swipe
 * components. `haptic: false` on the left three: each opens its own sheet,
 * which buzzes on its outcome, so only edit and delete buzz on the swipe.
 */
export const pantrySwipeActions = ({
  onFreeze,
  onStillGood,
  onConsume,
  onWaste,
  onRestock,
  onEdit,
  onDelete,
  t,
}: {
  onFreeze?: () => void;
  onStillGood?: () => void;
  onConsume?: () => void;
  onWaste?: () => void;
  onRestock?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  t: TranslateFn<'pantry'>;
}): { left: SwipeAction[]; right: SwipeAction[] } => {
  const left: SwipeAction[] = [];
  if (onFreeze)
    left.push({
      key: 'freeze',
      icon: 'snow-outline',
      label: t('freeze.action'),
      onPress: onFreeze,
    });
  if (onStillGood)
    left.push({
      key: 'stillGood',
      icon: 'checkmark-done-outline',
      label: t('pantryScreen.stockCheckStillGood'),
      onPress: onStillGood,
      haptic: false,
    });
  if (onConsume)
    left.push({
      key: 'consume',
      icon: 'restaurant-outline',
      label: t('swipeActions.consume'),
      onPress: onConsume,
      haptic: false,
    });
  if (onWaste)
    left.push({
      key: 'waste',
      icon: 'warning-outline',
      label: t('swipeActions.recordWaste'),
      onPress: onWaste,
      haptic: false,
    });
  if (onRestock)
    left.push({
      key: 'restock',
      icon: 'add-circle-outline',
      label: t('labels.restock'),
      onPress: onRestock,
      haptic: false,
    });

  const right: SwipeAction[] = [];
  if (onEdit) right.push(editAction(t('labels.edit'), onEdit));
  if (onDelete) right.push(deleteAction(t('labels.delete'), onDelete));

  return { left, right };
};
