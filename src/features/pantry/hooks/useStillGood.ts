import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useToday } from '#hooks/app/useToday';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import {
  daysUntilExpiry,
  spanOf,
  stillGoodMoves,
  type StillGoodMove,
} from '#domain/expiry';
import { useStockCheckAnswer } from '#features/pantry/hooks/useStockCheck';
import { useReadStackToCheck } from '#features/pantry/offline/stockCheckData';

/**
 * Asks whether a stack whose date has come is still good and for how long, and
 * moves the date on: a guess, and only for the packages that are due. A date
 * edit would state it for every package. Absent with `pantryTrackingFoundation`
 * off.
 */
export function useStillGood(): ((pantryItemId: string) => void) | undefined {
  const { t } = useTranslation('pantry');
  const enabled = useFeatureFlag('pantryTrackingFoundation');
  const answerStockCheck = useStockCheckAnswer();
  const readStack = useReadStackToCheck();
  const today = useToday();

  if (!enabled) return undefined;

  return pantryItemId => {
    const stack = readStack(pantryItemId);
    const moves = stack ? stillGoodMoves(stack, today) : [];
    if (!stack || moves.length === 0) return;
    const durationOf = ({ expiresOn }: StillGoodMove) =>
      spanOf(daysUntilExpiry(expiresOn, today), t);

    const vouch = async (move: StillGoodMove) => {
      const { refused, unsent } = await answerStockCheck([
        {
          row: { ...stack, stillGood: move },
          choice: { answer: 'STILL_GOOD' },
        },
      ]);
      const [first] = refused;
      if (first) alertService.alert(t('labels.error'), first.why);
      if (first || unsent.length > 0) return;
      toastService.success(
        t('stillGood.done', { name: stack.name, duration: durationOf(move) }),
      );
    };

    alertService.alert(t('stillGood.title'), t('stillGood.body'), [
      ...moves.map(move => ({
        text: t('stillGood.confirm', { duration: durationOf(move) }),
        onPress: () => {
          void vouch(move);
        },
      })),
      { text: t('labels.cancel'), style: 'cancel' },
    ]);
  };
}
