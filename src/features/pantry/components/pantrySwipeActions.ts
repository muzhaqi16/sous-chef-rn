import {
  deleteAction,
  editAction,
} from '#components/organisms/SwipeableItem/commonActions';
import type { TranslateFn } from '#i18n';
import type { SwipeAction } from '#components/organisms/SwipeableItem/types';

/**
 * The pantry's swipe vocabulary — left: freeze (a row that
 * suggests it) or still good (one past its date) / consume / waste / restock / fix
 * the count (a row with none left, which has nothing to take), right: edit / delete. Domain verbs belong to the feature, not the kit's swipe
 * components. `haptic: false` where the action opens a sheet or a dialog,
 * which buzzes on its outcome.
 */
export const pantrySwipeActions = ({
  onFreeze,
  onStillGood,
  onConsume,
  onWaste,
  onRestock,
  onFixCount,
  onEdit,
  onDelete,
  t,
}: {
  onFreeze?: () => void;
  onStillGood?: () => void;
  onConsume?: () => void;
  onWaste?: () => void;
  onRestock?: () => void;
  onFixCount?: () => void;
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
      label: t('jobs.use'),
      onPress: onConsume,
      haptic: false,
    });
  if (onWaste)
    left.push({
      key: 'waste',
      icon: 'warning-outline',
      label: t('jobs.throwOut'),
      onPress: onWaste,
      haptic: false,
    });
  if (onRestock)
    left.push({
      key: 'restock',
      icon: 'add-circle-outline',
      label: t('jobs.boughtMore'),
      onPress: onRestock,
      haptic: false,
    });
  if (onFixCount)
    left.push({
      key: 'fixCount',
      icon: 'calculator-outline',
      label: t('stockCount.title'),
      onPress: onFixCount,
      haptic: false,
    });

  const right: SwipeAction[] = [];
  if (onEdit) right.push(editAction(t('labels.edit'), onEdit));
  if (onDelete)
    right.push({
      ...deleteAction(t('labels.delete'), onDelete),
      haptic: false,
    });

  return { left, right };
};
