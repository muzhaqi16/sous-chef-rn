import type { Diet } from '#domain/diet';
import type {
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import {
  replacingDiets,
  type RestrictionChange,
  type RestrictionOutcome,
} from '#features/profile/domain/restrictionChange';
import type { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import type { useFoodDislikes } from '#features/profile/hooks/useFoodDislikes';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { errorService } from '#services/errorService';
import { generateEntityId } from '#utils/generateEntityId';

type Dietary = Pick<
  ReturnType<typeof useDietaryProfile>,
  'restrictions' | 'saveRestrictions'
>;

/** The changes the profile's sheets and rows make to a person's restrictions. */
export function useRestrictionEdits(
  { restrictions, saveRestrictions }: Dietary,
  { moveHere }: Pick<ReturnType<typeof useFoodDislikes>, 'moveHere'>,
) {
  const { t } = useTranslation('profile');

  const sayNotRemoved = (outcomes: readonly RestrictionOutcome[]) =>
    alertService.alert(
      t('labels.error'),
      outcomes.includes('changed')
        ? t('errors.changedElsewhereLatestShown')
        : t('dietary.removeRestrictionFailed'),
    );

  /** Adds them all; whether every one was added. */
  const addAll = async (
    kinds: RestrictionKind[],
    severity: RestrictionSeverity,
  ): Promise<boolean> => {
    try {
      const outcomes = await saveRestrictions(
        kinds.map(restriction => ({
          type: 'add',
          id: generateEntityId(),
          restriction,
          severity,
        })),
      );
      return outcomes.every(outcome => outcome === 'saved');
    } catch (error) {
      errorService.reportError(error, {
        operation: 'DietaryProfile.addRestrictions',
      });
      return false;
    }
  };

  const changeSeverity = async (
    id: string,
    severity: RestrictionSeverity,
  ): Promise<RestrictionOutcome> => {
    const [outcome] = await saveRestrictions([
      { type: 'severity', id, severity },
    ]);
    return outcome ?? 'failed';
  };

  /** Adds the diets picked and drops the others; whether every one was added. */
  const changeDiets = async (
    added: Diet[],
    removedIds: string[],
  ): Promise<boolean> => {
    const changes = replacingDiets(
      [
        ...added.map(
          (diet): RestrictionChange => ({
            type: 'add',
            id: generateEntityId(),
            restriction: { diet },
            severity: 'PREFERENCE',
          }),
        ),
        ...removedIds.map((id): RestrictionChange => ({ type: 'remove', id })),
      ],
      restrictions ?? [],
    );
    const outcomes = await saveRestrictions(changes);
    const failedOf = (type: RestrictionChange['type']) =>
      outcomes.filter(
        (outcome, at) => outcome !== 'saved' && changes[at]?.type === type,
      );
    const notRemoved = failedOf('remove');
    if (notRemoved.length > 0) sayNotRemoved(notRemoved);
    return failedOf('add').length === 0;
  };

  /** Asks before a restriction goes, by the label its row shows. */
  const confirmRemove = ({ id, label }: { id: string; label: string }) => {
    const held = restrictions?.find(row => row.id === id);
    // Only a food avoided by choice may be one the person merely dislikes.
    const movable = held?.severity === 'PREFERENCE' ? held.item : null;
    alertService.alert(
      t('labels.removeNamed', { name: label }),
      [
        t('dietary.removeRestrictionConfirm'),
        ...(movable ? [t('dislikedFoods.moveConfirm')] : []),
      ].join('\n\n'),
      [
        ...(movable
          ? [
              {
                text: t('dislikedFoods.moveHere', {
                  list: t('dislikedFoods.title'),
                }),
                onPress: () => {
                  void moveHere(movable, id);
                },
              },
            ]
          : []),
        {
          text: t('labels.remove'),
          style: 'destructive',
          onPress: () => {
            void saveRestrictions([{ type: 'remove', id }]).then(outcomes => {
              if (!outcomes.includes('saved')) sayNotRemoved(outcomes);
            });
          },
        },
        { text: t('labels.cancel'), style: 'cancel' },
      ],
    );
  };

  return { addAll, changeSeverity, changeDiets, confirmRemove };
}
