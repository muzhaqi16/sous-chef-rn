import { useEffect, useEffectEvent, useState } from 'react';
import type { EntityKey } from '#apollo/utils/entityKey';
import { foodNameKey } from '#domain/sameFood';
import { pantryItemsNow } from '#entities/pantryItem/pantryItemData';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { useOldFood } from '#features/pantry/hooks/useOldFood';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { Telemetry } from '#services/telemetry';
import { useIsApiUnavailable } from '#store/useAppStore';
import {
  useReceiptDraft,
  useReceiptDraftActions,
} from '../store/receiptDraftStore';
import type { ReceiptReview } from './useReceiptReview';
import { UseReceiptOldFood_ItemFragmentDoc } from './useReceiptOldFood.generated';

/** The most stacks one check asks about. */
const STACKS_PER_ROUND = 5;

/** Each food once, by its name: two cartons of milk are one food. */
const foodNamesOf = (
  stacks: readonly { readonly name: string }[],
): string[] => [
  ...new Map(stacks.map(({ name }) => [foodNameKey(name), name])).values(),
];

/**
 * The check of the old food a receipt's lines may replace: asked once its
 * lines are matched, and only where it can be answered. An answer is about the
 * old food alone, so it stands whether or not the receipt is then added.
 */
export function useReceiptOldFood({
  toStockItemIds,
  purchasedOn,
  matchState,
}: Pick<ReceiptReview, 'toStockItemIds' | 'purchasedOn' | 'matchState'>) {
  const isEnabled = useFeatureFlag('pantryTrackingFoundation');
  const isApiUnavailable = useIsApiUnavailable();
  const { canEditItems } = usePantryPermissions();
  const { pantry } = useCurrentPantry();
  const { isShown, isClosed, answeredIds } = useReceiptDraft()?.oldFood ?? {};
  const { noteOldFood } = useReceiptDraftActions();
  // One opening of the check: its stacks stay as asked while answers land.
  const [round, setRound] = useState<readonly string[] | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const canAsk =
    isEnabled &&
    !isApiUnavailable &&
    canEditItems &&
    !isClosed &&
    matchState === 'done';
  const itemIds = canAsk ? [...new Set(toStockItemIds)] : [];
  const items = useFragmentList({
    fragment: UseReceiptOldFood_ItemFragmentDoc,
    fragmentName: 'useReceiptOldFood_item',
    from: itemIds.map(id => ({ __typename: 'Item', id } satisfies EntityKey)),
  });
  const { stacks: old, asking } = useOldFood(
    pantry?.id ?? null,
    itemIds.map((itemId, at) => ({
      itemId,
      foodId: items[at]?.rootId ?? null,
    })),
    purchasedOn,
  );
  // Whole at first, so its words never change as somebody starts to read them.
  const stacks =
    asking && !isShown
      ? []
      : old.filter(({ id }) => !answeredIds?.includes(id));
  const names = foodNamesOf(stacks);

  const isOffered = stacks.length > 0;
  const noteShown = useEffectEvent(() => {
    if (isShown) return;
    noteOldFood({ isShown: true });
    Telemetry.trackEvent('receipt_stock_check_shown', { foods: names.length });
  });
  useEffect(() => {
    if (isOffered) noteShown();
  }, [isOffered]);

  return {
    /** The stacks it would ask about, those past their date first. */
    count: stacks.length,
    names,
    open: () => {
      Telemetry.trackEvent('receipt_stock_check_taken', {
        foods: names.length,
      });
      setRound(stacks.slice(0, STACKS_PER_ROUND).map(({ id }) => id));
      setIsOpen(true);
    },
    close: () => noteOldFood({ isClosed: true }),
    /** The sheet's props, or null until a round is opened. */
    sheet: round && {
      visible: isOpen,
      pantryItemIds: round,
      onDismiss: () => setIsOpen(false),
      onSaved: (recordedIds: readonly string[]) => {
        if (recordedIds.length === 0) return;
        noteOldFood({ answeredIds: recordedIds });
        const checked = pantryItemsNow(recordedIds);
        Telemetry.trackEvent('receipt_stock_check_saved', {
          foods_checked: foodNamesOf(checked).length,
          foods_gone: foodNamesOf(
            checked.filter(({ heldQuantity }) => heldQuantity <= 0),
          ).length,
        });
      },
    },
  };
}
