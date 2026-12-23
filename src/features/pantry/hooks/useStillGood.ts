import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useToday } from '#hooks/app/useToday';
import { alertService } from '#services/alertService';
import { translateIn } from '#i18n';
import { stillGoodMove } from '#domain/expiry';
import { useStockCheckAnswer } from '#features/pantry/hooks/useStockCheck';
import { useStacksToCheck } from '#features/pantry/offline/stockCheckData';

const t = translateIn('pantry');

/**
 * Vouches for a stack whose date has come, answering it as a stock check reads
 * it, from the same row the screen shows: the date moves on, as a guess.
 * Absent with `pantryTrackingFoundation` off.
 */
export function useStillGood(itemId: string): (() => void) | undefined {
  const enabled = useFeatureFlag('pantryTrackingFoundation');
  const answerStockCheck = useStockCheckAnswer();
  const [shown] = useStacksToCheck([itemId]);
  const today = useToday();

  const confirmStillGood = async () => {
    const move = shown ? stillGoodMove(shown, today) : null;
    if (!shown || !move) return;
    const { refused } = await answerStockCheck([
      {
        row: {
          id: shown.id,
          pantryId: shown.pantryId,
          seen: shown.seen,
          name: shown.name,
          stillGood: move,
        },
        choice: { answer: 'STILL_GOOD' },
      },
    ]);
    const [first] = refused;
    if (first) alertService.alert(t('labels.error'), first.why);
  };

  if (!enabled) return undefined;
  return () => {
    void confirmStillGood();
  };
}
