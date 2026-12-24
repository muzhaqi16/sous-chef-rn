import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useToday } from '#hooks/app/useToday';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import { daysUntilExpiry, spanOf, stillGoodMove } from '#domain/expiry';
import { useStockCheckAnswer } from '#features/pantry/hooks/useStockCheck';
import { useReadStackToCheck } from '#features/pantry/offline/stockCheckData';

/**
 * Asks whether a stack whose date has come is still good, and moves the date on
 * by the API's step: a guess, and only for the packages that are due. A date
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
    const move = stack && stillGoodMove(stack, today);
    if (!move) return;
    const duration = spanOf(daysUntilExpiry(move.expiresOn, today), t);

    const vouch = async () => {
      const { refused, unsent } = await answerStockCheck([
        {
          row: { ...stack, stillGood: move },
          choice: { answer: 'STILL_GOOD' },
        },
      ]);
      const [first] = refused;
      if (first) alertService.alert(t('labels.error'), first.why);
      if (first || unsent.length > 0) return;
      toastService.success(t('stillGood.done', { name: stack.name, duration }));
    };

    alertService.alert(t('stillGood.title'), t('stillGood.body'), [
      {
        text: t('stillGood.confirm', { duration }),
        onPress: () => {
          void vouch();
        },
      },
      { text: t('labels.cancel'), style: 'cancel' },
    ]);
  };
}
