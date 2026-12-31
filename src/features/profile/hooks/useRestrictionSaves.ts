import { useState } from 'react';
import type { Diet, Intolerance } from '#domain/diet';
import type {
  HealthGoal,
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import type { RestrictionOutcome } from '#features/profile/domain/restrictionChange';
import {
  dietChanges,
  type SectionRestriction,
} from '#features/profile/utils/restrictionSections';
import { useTranslation, type TranslationKey } from '#i18n';
import { alertService } from '#services/alertService';
import { logger } from '#utils/environment';
import { executeWriteWithFinally } from '#utils/finallyHelpers';

/** The headings a sheet of choices saves to. */
type ChoiceSection = 'diet' | 'constraint' | 'intolerance' | 'goal';

/** How strictly what each heading adds holds, and what a failure says. */
const ADDS: Record<
  Exclude<ChoiceSection, 'diet'>,
  { severity: RestrictionSeverity; failed: TranslationKey<'profile'> }
> = {
  constraint: {
    severity: 'PREFERENCE',
    failed: 'dietaryProfile.addConstraintsFailed',
  },
  intolerance: {
    severity: 'INTOLERANCE',
    failed: 'dietaryProfile.addIntolerancesFailed',
  },
  goal: { severity: 'GOAL', failed: 'dietaryProfile.addGoalsFailed' },
};

export interface RestrictionWrites {
  /** Whether every one was added. */
  onAdd: (
    restrictions: RestrictionKind[],
    severity: RestrictionSeverity,
  ) => Promise<boolean>;
  onChangeSeverity: (
    id: string,
    severity: RestrictionSeverity,
  ) => Promise<RestrictionOutcome>;
  /** Adds the diets picked and removes the rows of those dropped. */
  onChangeDiets: (added: Diet[], removedIds: string[]) => Promise<boolean>;
}

/**
 * Saves what the profile's sheets picked. A failure is told here and leaves the
 * sheet as it is; `onSaved` closes it, as when nothing was picked.
 */
export function useRestrictionSaves({
  restrictions,
  onAdd,
  onChangeSeverity,
  onChangeDiets,
  onSaved,
}: RestrictionWrites & {
  restrictions: readonly SectionRestriction[];
  onSaved: (section: ChoiceSection) => void;
}) {
  const { t } = useTranslation('profile');
  const [saving, setSaving] = useState<Record<ChoiceSection, boolean>>({
    diet: false,
    constraint: false,
    intolerance: false,
    goal: false,
  });

  const save = (
    section: ChoiceSection,
    write: () => Promise<boolean>,
    failed: TranslationKey<'profile'>,
  ) => {
    const sayFailed = () => alertService.alert(t('labels.error'), t(failed));
    void executeWriteWithFinally(
      async () => {
        if (await write()) onSaved(section);
        else sayFailed();
      },
      pending => setSaving(current => ({ ...current, [section]: pending })),
      error => {
        logger.error('Dietary restriction write threw', { error });
        sayFailed();
      },
    );
  };

  const isHeld = ({ diet, intolerance, healthGoal }: RestrictionKind) =>
    restrictions.some(
      row =>
        (!!diet && row.diet === diet) ||
        (!!intolerance && row.intolerance === intolerance) ||
        (!!healthGoal && row.healthGoal === healthGoal),
    );

  const addAll = (
    section: Exclude<ChoiceSection, 'diet'>,
    picked: RestrictionKind[],
  ) => {
    // Done again after a part was refused: the sheet still has the rest picked.
    const missing = picked.filter(kind => !isHeld(kind));
    if (missing.length === 0) {
      onSaved(section);
      return;
    }
    const { severity, failed } = ADDS[section];
    save(section, () => onAdd(missing, severity), failed);
  };

  return {
    saving,
    saveDiets: (picked: Diet[]) => {
      const { added, removedIds } = dietChanges(restrictions, picked);
      if (added.length === 0 && removedIds.length === 0) {
        onSaved('diet');
        return;
      }
      save(
        'diet',
        () => onChangeDiets(added, removedIds),
        'dietaryProfile.updateDietFailed',
      );
    },
    saveConstraints: (picked: Diet[]) =>
      addAll(
        'constraint',
        picked.map(diet => ({ diet })),
      ),
    saveIntolerances: (picked: Intolerance[]) =>
      addAll(
        'intolerance',
        picked.map(intolerance => ({ intolerance })),
      ),
    saveGoals: (picked: HealthGoal[]) =>
      addAll(
        'goal',
        picked.map(healthGoal => ({ healthGoal })),
      ),
    /** Avoids a food; one avoided already takes the new reason. */
    avoidFood: async (
      food: { id: string; name: string },
      severity: RestrictionSeverity,
    ): Promise<boolean> => {
      const held = restrictions.find(({ item }) => item?.id === food.id);
      if (held?.severity === severity) return true;
      if (!held) {
        const added = await onAdd([{ item: food.id }], severity);
        if (!added) {
          alertService.alert(
            t('labels.error'),
            t('dietaryProfile.addFoodFailed'),
          );
        }
        return added;
      }
      const change = await onChangeSeverity(held.id, severity);
      if (change === 'saved') return true;
      const told = {
        gone: t('dietaryProfile.reasonLostFood', { name: food.name }),
        changed: t('errors.changedElsewhereLatestShown'),
        failed: t('dietaryProfile.changeReasonFailed'),
      };
      alertService.alert(t('labels.error'), told[change]);
      return false;
    },
  };
}
