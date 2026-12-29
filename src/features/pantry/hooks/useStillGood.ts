import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useToday } from '#hooks/app/useToday';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import {
  daysUntilExpiry,
  spanOf,
  spoilsUnseen,
  stillGoodMove,
  stillGoodMoves,
  type StillGoodMove,
} from '#domain/expiry';
import { useStockCheckAnswer } from '#features/pantry/hooks/useStockCheck';
import { datedStackNow } from '#features/pantry/offline/stockCheckData';

/**
 * Asks whether a stack whose date has come is still good and for how long, or
 * was frozen, and moves the date on: a guess, and only for the packages that are
 * due. A date edit would state it for every package. Absent with
 * `pantryTrackingFoundation` off.
 */
export function useStillGood(): ((pantryItemId: string) => void) | undefined {
  const { t } = useTranslation('pantry');
  const enabled = useFeatureFlag('pantryTrackingFoundation');
  const answerStockCheck = useStockCheckAnswer();
  const today = useToday();

  if (!enabled) return undefined;

  return pantryItemId => {
    const stack = datedStackNow(pantryItemId);
    const moves = stack ? stillGoodMoves(stack, today) : [];
    if (!stack || moves.length === 0) return;
    const durationOf = ({ expiresOn }: StillGoodMove) =>
      spanOf(daysUntilExpiry(expiresOn, today), t);

    const vouch = async (move: StillGoodMove | null, isFrozen: boolean) => {
      const { refused, unsent, frozen } = await answerStockCheck([
        {
          row: { ...stack, stillGood: move },
          choice: { answer: 'STILL_GOOD' },
          isFrozen,
        },
      ]);
      const [first] = refused;
      if (first) alertService.alert(t('labels.error'), first.why);
      if (first || unsent.length > 0) return;
      const { name } = stack;
      if (frozen.length > 0) {
        toastService.success(t('freeze.done', { name }));
      } else if (move) {
        toastService.success(
          t('stillGood.done', { name, duration: durationOf(move) }),
        );
      }
    };

    const advice = [
      t('stillGood.look'),
      ...(spoilsUnseen(stack) ? [t('stillGood.unseen')] : []),
      // A guess a few days long is no label's date.
      ...(stack.expiryKind === 'PERISHABLE_ESTIMATE'
        ? []
        : [t('stillGood.labelDate')]),
    ];
    alertService.alert(t('stillGood.title'), advice.join(' '), [
      ...moves.map(move => ({
        text: t('stillGood.confirm', { duration: durationOf(move) }),
        onPress: () => {
          void vouch(move, false);
        },
      })),
      ...(stack.isInFreezer
        ? []
        : [
            {
              text: t('freeze.stated'),
              onPress: () => {
                void vouch(stillGoodMove(stack, today), true);
              },
            },
          ]),
      { text: t('labels.cancel'), style: 'cancel' },
    ]);
  };
}
