import type { ToastOptions } from '#platform/presenters';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { heldListHomeId } from '#entities/shoppingList/shoppingListData';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { useStockCheckAnswer } from '#features/pantry/hooks/useStockCheck';
import { datedStacksNow } from '#features/pantry/offline/stockCheckData';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useSelectedHomeId, useSelectedPantryId } from '#store/useAppStore';

/** What the toast that confirms an add says and offers besides. */
type GoneOffer = Pick<ToastOptions, 'action' | 'detail'>;

/** A catalog item just put on a list. */
interface ListedFood {
  readonly listId: string;
  readonly itemId: string;
  readonly name: string;
}

/**
 * For a food just put on a list: says the selected pantry still has some, and
 * offers one tap that answers it is gone. Nothing where it has none, the list
 * is not of the pantry's home, the person may not edit the pantry, or
 * `pantryTrackingFoundation` is off.
 */
export function useGoneOffer(): (food: ListedFood) => GoneOffer | undefined {
  const { t } = useTranslation('pantry');
  const enabled = useFeatureFlag('pantryTrackingFoundation');
  const { canEditItems } = usePantryPermissions();
  const homeId = useSelectedHomeId();
  const pantryId = useSelectedPantryId();
  const answerStockCheck = useStockCheckAnswer();

  return ({ listId, itemId, name }) => {
    if (!enabled || !canEditItems) return undefined;
    if (homeId === null || heldListHomeId(listId) !== homeId) return undefined;
    const stacks = datedStacksNow(pantryId, itemId);
    if (stacks.length === 0) return undefined;

    const markGone = async () => {
      const { refused, unsent } = await answerStockCheck(
        stacks.map(stack => ({
          row: { ...stack, stillGood: null },
          choice: { answer: 'USED_UP' },
        })),
      );
      const [first] = refused;
      if (first) alertService.alert(t('labels.error'), first.why);
      if (first || unsent.length > 0) return;
      toastService.success(t('goneOffer.done', { name }));
    };

    Telemetry.trackEvent('gone_offer_shown');
    return {
      detail: t('goneOffer.stillHeld'),
      action: {
        label: t('pantryScreen.stockCheckGone'),
        onPress: () => {
          Telemetry.trackEvent('gone_offer_taken');
          void markGone();
        },
      },
    };
  };
}
