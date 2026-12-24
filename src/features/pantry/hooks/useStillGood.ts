import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useToday } from '#hooks/app/useToday';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import { addDaysToKey } from '#domain/dateKey';
import { daysUntilExpiry, spanOf, stillGoodMove } from '#domain/expiry';
import { useStockCheckAnswer } from '#features/pantry/hooks/useStockCheck';
import { useUpdatePantryItem } from '#features/pantry/offline/pantryData';
import {
  holdsLaterPackage,
  useReadStackToCheck,
} from '#features/pantry/offline/stockCheckData';

/** A few more days, or another week. */
const EXTRA_DAYS = [3, 7];

/**
 * Asks how much longer a stack whose date has come is good for, and moves the
 * date on. The API's step moves only the packages that are due; a day count is
 * a date edit, which moves them all, so a stack with a later package has only
 * the step. Absent with `pantryTrackingFoundation` off.
 */
export function useStillGood(): ((pantryItemId: string) => void) | undefined {
  const { t } = useTranslation('pantry');
  const enabled = useFeatureFlag('pantryTrackingFoundation');
  const answerStockCheck = useStockCheckAnswer();
  const { updatePantryItem } = useUpdatePantryItem();
  const readStack = useReadStackToCheck();
  const today = useToday();

  if (!enabled) return undefined;

  return pantryItemId => {
    const stack = readStack(pantryItemId);
    if (!stack?.expiresOn || daysUntilExpiry(stack.expiresOn, today) > 0) {
      return;
    }
    const { name } = stack;
    const move = stillGoodMove(stack, today);
    const step = move && daysUntilExpiry(move.expiresOn, today);

    const vouch = async (): Promise<boolean> => {
      const { refused, unsent } = await answerStockCheck([
        {
          row: { ...stack, stillGood: move },
          choice: { answer: 'STILL_GOOD' },
        },
      ]);
      const [first] = refused;
      if (first) alertService.alert(t('labels.error'), first.why);
      return !first && unsent.length === 0;
    };
    const extend = async (days: number) => {
      const stands =
        days === step
          ? await vouch()
          : await updatePantryItem(pantryItemId, {
              expiresOn: addDaysToKey(today, days),
            });
      if (!stands) return;
      toastService.success(
        t('stillGood.done', { name, duration: spanOf(days, t) }),
      );
    };

    const extra = holdsLaterPackage(pantryItemId, today) ? [] : EXTRA_DAYS;
    const choices = [...new Set([...extra, ...(step ? [step] : [])])].sort(
      (a, b) => a - b,
    );
    alertService.alert(t('stillGood.title'), t('stillGood.body'), [
      ...choices.map(days => ({
        text:
          days === step
            ? t('stillGood.suggested', { duration: spanOf(days, t) })
            : spanOf(days, t),
        onPress: () => {
          void extend(days);
        },
      })),
      { text: t('labels.cancel'), style: 'cancel' },
    ]);
  };
}
