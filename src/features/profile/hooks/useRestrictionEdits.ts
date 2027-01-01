import type { Diet } from '#domain/diet';
import { restrictionLabelKey } from '#domain/dietary';
import type { HealthGoal } from '#entities/account/domain/dietaryRestriction';
import {
  allergenKey,
  avoidedChanges,
  foodKey,
  type Avoided,
} from '#features/profile/domain/dietaryAnswers';
import {
  replacingDiets,
  type RestrictionChange,
  type RestrictionOutcome,
} from '#features/profile/domain/restrictionChange';
import type { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import type { useFoodDislikes } from '#features/profile/hooks/useFoodDislikes';
import { dietChanges } from '#features/profile/utils/restrictionSections';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { errorService } from '#services/errorService';
import { generateEntityId } from '#utils/generateEntityId';

type Dietary = Pick<
  ReturnType<typeof useDietaryProfile>,
  'restrictions' | 'saveRestrictions'
>;

/**
 * The changes the profile's sheets and rows make to a person's restrictions.
 * A sheet has closed by the time its save is answered, so each failure is told
 * here.
 */
export function useRestrictionEdits(
  { restrictions, saveRestrictions }: Dietary,
  { moveHere }: Pick<ReturnType<typeof useFoodDislikes>, 'moveHere'>,
) {
  const { t } = useTranslation('profile');
  const held = restrictions ?? [];

  const sayFailed = (why: string) => alertService.alert(t('labels.error'), why);

  const sayNotRemoved = (outcomes: readonly RestrictionOutcome[]) =>
    sayFailed(
      outcomes.includes('changed')
        ? t('errors.changedElsewhereLatestShown')
        : t('dietary.removeRestrictionFailed'),
    );

  /** What became of each change; every one failed where the save threw. */
  const outcomesOf = async (
    changes: readonly RestrictionChange[],
  ): Promise<RestrictionOutcome[]> => {
    if (changes.length === 0) return [];
    try {
      return await saveRestrictions(changes);
    } catch (error) {
      errorService.reportError(error, {
        operation: 'DietaryProfile.saveRestrictions',
      });
      return changes.map(() => 'failed');
    }
  };

  /** Adds the diets newly picked and drops those left out. */
  const saveDiets = async (picked: readonly Diet[]): Promise<void> => {
    const { added, removedIds } = dietChanges(held, picked);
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
      held,
    );
    const outcomes = await outcomesOf(changes);
    const failedOf = (type: RestrictionChange['type']) =>
      outcomes.filter(
        (outcome, at) => outcome !== 'saved' && changes[at]?.type === type,
      );
    const notRemoved = failedOf('remove');
    if (failedOf('add').length > 0) {
      sayFailed(t('dietaryProfile.updateDietFailed'));
    } else if (notRemoved.length > 0) {
      sayNotRemoved(notRemoved);
    }
  };

  const saveGoals = async (picked: readonly HealthGoal[]): Promise<void> => {
    const outcomes = await outcomesOf(
      picked
        .filter(goal => !held.some(({ healthGoal }) => healthGoal === goal))
        .map(healthGoal => ({
          type: 'add',
          id: generateEntityId(),
          restriction: { healthGoal },
          severity: 'GOAL',
        })),
    );
    if (outcomes.some(outcome => outcome !== 'saved')) {
      sayFailed(t('dietaryProfile.addGoalsFailed'));
    }
  };

  const namesIn = ({ allergens, foods }: Avoided): [string, string][] => [
    ...allergens.map(({ value }): [string, string] => [
      allergenKey(value),
      t(restrictionLabelKey({ intolerance: value })),
    ]),
    ...foods.map(({ id, name }): [string, string] => [foodKey(id), name]),
  ];

  /** Makes what was `shown` as avoided what was `given`, telling by name what was not. */
  const saveAvoided = async (given: Avoided, shown: Avoided): Promise<void> => {
    const planned = avoidedChanges(shown, given, held, generateEntityId);
    const outcomes = await outcomesOf([...planned.values()]);
    const names = new Map([...namesIn(shown), ...namesIn(given)]);
    const namesOf = (wanted: RestrictionOutcome) =>
      [...planned.keys()].flatMap((key, at) =>
        outcomes[at] === wanted ? [names.get(key) ?? t('labels.unknown')] : [],
      );
    const failed = namesOf('failed');
    const told = [
      ...namesOf('gone').map(name =>
        t('dietaryProfile.reasonLostFood', { name }),
      ),
      ...(failed.length > 0
        ? [t('dietaryProfile.avoidSaveFailed', { names: failed.join(', ') })]
        : []),
      ...(namesOf('changed').length > 0
        ? [t('errors.changedElsewhereLatestShown')]
        : []),
    ];
    if (told.length > 0) sayFailed(told.join('\n\n'));
  };

  /** Asks before a restriction goes, by the label its row shows. */
  const confirmRemove = ({ id, label }: { id: string; label: string }) => {
    const row = held.find(restriction => restriction.id === id);
    // Only a food avoided by choice may be one the person merely dislikes.
    const movable = row?.severity === 'PREFERENCE' ? row.item : null;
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

  return { saveDiets, saveGoals, saveAvoided, confirmRemove };
}
