import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useToday } from '#hooks/app/useToday';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import {
  daysUntilExpiry,
  isPastDate,
  spanOf,
  spoilsUnseen,
  stillGoodMove,
  stillGoodMoves,
  type StillGoodMove,
} from '#domain/expiry';
import {
  useStockCheckAnswer,
  type AnsweredRow,
  type RowAnswer,
} from '#features/pantry/hooks/useStockCheck';
import { datedStackNow } from '#features/pantry/offline/stockCheckData';

/**
 * Asks whether a stack whose date has come is still good and for how long, and
 * moves the date on: a guess, and only for the packages that are due. A date edit
 * would state it for every package. One that was frozen moves there, vouched for
 * only if it went in before its date. Absent with `pantryTrackingFoundation` off.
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

    /** Records the answer; null, once said, where it was refused or not sent. */
    const record = async (
      stillGood: AnsweredRow['stillGood'],
      answer: Omit<RowAnswer, 'row'>,
    ) => {
      const { refused, unsent, frozen } = await answerStockCheck([
        { row: { ...stack, stillGood }, ...answer },
      ]);
      const [first] = refused;
      if (first) alertService.alert(t('labels.error'), first.why);
      return first || unsent.length > 0 ? null : { frozen };
    };

    const vouch = async (move: StillGoodMove) => {
      if (await record(move, { choice: { answer: 'STILL_GOOD' } })) {
        toastService.success(
          t('stillGood.done', { name: stack.name, duration: durationOf(move) }),
        );
      }
    };

    const wasFrozen = async (inTime: boolean) => {
      const recorded = await record(
        inTime ? stillGoodMove(stack, today) : null,
        {
          choice: { answer: inTime ? 'STILL_GOOD' : 'STILL_HAVE' },
          isFrozen: true,
        },
      );
      const [frozen] = recorded?.frozen ?? [];
      if (!frozen) return;
      toastService.success(t('freeze.done', { name: frozen.name }), {
        action: { label: t('labels.undo'), onPress: frozen.undo },
      });
    };

    const unseen = spoilsUnseen(stack) ? [t('stillGood.unseen')] : [];

    // Freezing keeps food as it went in: past its date, it stays so.
    const askWhenFrozen = () =>
      alertService.alert(
        t('freeze.askWhen'),
        [t('freeze.staysPast'), ...unseen].join(' '),
        [
          {
            text: t('freeze.beforeDate'),
            onPress: () => {
              void wasFrozen(true);
            },
          },
          {
            text: t('freeze.afterDate'),
            onPress: () => {
              void wasFrozen(false);
            },
          },
          { text: t('labels.cancel'), style: 'cancel' },
        ],
      );

    const advice = [
      t('stillGood.look'),
      ...unseen,
      // A guess a few days long is no label's date.
      ...(stack.expiryKind === 'PERISHABLE_ESTIMATE'
        ? []
        : [t('stillGood.labelDate')]),
    ];
    alertService.alert(t('stillGood.title'), advice.join(' '), [
      ...moves.map(move => ({
        text: t('stillGood.confirm', { duration: durationOf(move) }),
        onPress: () => {
          void vouch(move);
        },
      })),
      ...(stack.isInFreezer
        ? []
        : [
            {
              text: t('freeze.stated'),
              onPress: () => {
                if (isPastDate(stack, today)) askWhenFrozen();
                else void wasFrozen(true);
              },
            },
          ]),
      { text: t('labels.cancel'), style: 'cancel' },
    ]);
  };
}
