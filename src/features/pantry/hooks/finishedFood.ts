import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  foodsOutNow,
  pantryItemsNow,
} from '#entities/pantryItem/pantryItemData';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { usesWithoutAccount } from '#store/accessors';
import { cappedNames } from '#utils/cappedNames';

const t = translateIn('pantry');

/**
 * The stacks of the finished food a stack is of; none while the pantry still has
 * some of it. One row stands for them all under Out of stock, so a delete takes
 * every one.
 */
export const finishedStacksOf = (itemId: string): readonly PantryItem[] =>
  foodsOutNow([itemId], { byName: usesWithoutAccount() })[0] ?? [];

/** What its other stacks go by; null when they share the stack's own name. */
function otherNamesOf(itemId: string): string | null {
  const stacks = finishedStacksOf(itemId);
  const own = stacks.find(({ id }) => id === itemId)?.name;
  const names = new Set(stacks.map(({ name }) => name));
  if (own) names.delete(own);
  const { shown, remainder } = cappedNames([...names]);
  if (!shown) return null;
  return remainder > 0
    ? t('dietaryAlerts.andMore', { label: shown, count: remainder })
    : shown;
}

const heldNameOf = (itemId: string) => pantryItemsNow([itemId])[0]?.name;

/** Asks before a food is deleted, from its page or its row, saying what goes with it. */
export function askToDelete(itemId: string, onConfirm: () => void) {
  const name = heldNameOf(itemId);
  const names = otherNamesOf(itemId);
  alertService.alert(
    // Names what goes, so the confirmation can't be read against another item.
    name ? t('labels.deleteNamed', { name }) : t('labels.delete'),
    names ? t('deleteItem.takesOthers', { names }) : t('deleteItem.takes'),
    destructiveConfirm(t('labels.delete'), onConfirm),
  );
}

/** What says a food was deleted, read while it is held; null for one that is not. */
export function deletedText(itemId: string): string | null {
  const name = heldNameOf(itemId);
  return name ? t('deleteItem.done', { name }) : null;
}
