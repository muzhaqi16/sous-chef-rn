import type { Diet } from '#domain/diet';
import { dietGroup } from '#domain/dietary';
import type {
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import type { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import type { useFoodDislikes } from '#features/profile/hooks/useFoodDislikes';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { errorService } from '#services/errorService';

type Dietary = Pick<
  ReturnType<typeof useDietaryProfile>,
  'restrictions' | 'addDietaryRestriction' | 'removeDietaryRestriction'
>;

/** The changes to a person's restrictions that take a question or several writes. */
export function useRestrictionEdits(
  { restrictions, addDietaryRestriction, removeDietaryRestriction }: Dietary,
  { moveHere }: Pick<ReturnType<typeof useFoodDislikes>, 'moveHere'>,
) {
  const { t } = useTranslation('profile');

  const sayNotRemoved = () =>
    alertService.alert(t('labels.error'), t('dietary.removeRestrictionFailed'));

  /** Adds them all; whether every one was added. */
  const addAll = async (
    kinds: RestrictionKind[],
    severity: RestrictionSeverity,
  ): Promise<boolean> => {
    let allAdded = false;
    try {
      const added = await Promise.all(
        kinds.map(kind => addDietaryRestriction(kind, severity)),
      );
      allAdded = added.every(Boolean);
    } catch (error) {
      errorService.reportError(error, {
        operation: 'DietaryProfile.addRestrictions',
      });
    }
    return allAdded;
  };

  // Adds before it removes: a dropped diet goes only once no add in its group
  // failed, so a group never holds two and a failed add keeps its old diet.
  const changeDiets = async (
    added: Diet[],
    removedIds: string[],
  ): Promise<boolean> => {
    const outcomes = await Promise.all(
      added.map(diet => addDietaryRestriction({ diet }, 'PREFERENCE')),
    );
    const failedGroups = new Set(
      added.flatMap((diet, index) =>
        outcomes[index] ? [] : [dietGroup(diet)],
      ),
    );
    const removable = removedIds.filter(id => {
      const diet = restrictions?.find(row => row.id === id)?.diet;
      return !diet || !failedGroups.has(dietGroup(diet));
    });
    const removed = await Promise.all(
      removable.map(id => removeDietaryRestriction(id)),
    );
    // A silent failure here leaves two diets of one group held.
    if (!removed.every(Boolean)) sayNotRemoved();
    return failedGroups.size === 0;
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
            void removeDietaryRestriction(id).then(removed => {
              if (!removed) sayNotRemoved();
            });
          },
        },
        { text: t('labels.cancel'), style: 'cancel' },
      ],
    );
  };

  return { addAll, changeDiets, confirmRemove };
}
