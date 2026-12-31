import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { alertService } from '#services/alertService';
import {
  RestrictionSection,
  type RestrictionSectionItem,
} from '#features/profile/components/RestrictionSection/RestrictionSection';
import { MultiSelectChipSheet } from '#components/organisms/MultiSelectChipSheet/MultiSelectChipSheet';
import { AvoidFoodSheet } from '#features/profile/ui/AvoidFoodSheet';
import { avoidedLabel } from '#features/profile/ui/avoidedLabel';
import type { Diet, Intolerance } from '#domain/diet';
import type { ShownRestriction } from '#features/profile/hooks/useDietaryProfile';
import type {
  HealthGoal,
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import {
  DIET_OPTIONS,
  HEALTH_GOAL_OPTIONS,
  INTOLERANCE_OPTIONS,
  isLifestyleDiet,
  restrictionLabelKey,
  withDietPicked,
} from '#domain/dietary';
import { executeWriteWithFinally } from '#utils/finallyHelpers';
import { logger } from '#utils/environment';
import type { ActiveSheet } from '#hooks/ui/useActiveSheet';
import type { DietaryProfileSheet } from './dietaryProfileSheet';

// Diets held one per group (an animal-food diet, an eating style) vs stackable
// constraints, derived from the shared classification.
const LIFESTYLE_DIETS = DIET_OPTIONS.filter(d => isLifestyleDiet(d.value));
const CONSTRAINT_DIETS = DIET_OPTIONS.filter(d => !isLifestyleDiet(d.value));

type DietaryRestrictionSelectorProps = {
  existingRestrictions: readonly Pick<
    ShownRestriction,
    'id' | 'diet' | 'intolerance' | 'healthGoal' | 'item' | 'severity'
  >[];
  onAdd: (
    restrictions: RestrictionKind[],
    severity: RestrictionSeverity,
    /** The restriction taken off for this one, where it changes the reason. */
    replacesId?: string,
  ) => Promise<boolean>;
  onRemove: (item: RestrictionSectionItem) => void;
  /** Takes a restriction off without asking; resolves whether it went. */
  onTakeOff: (id: string) => Promise<boolean>;
  /** Adds the diets picked, then removes the rows of those dropped. */
  onChangeDiets: (added: Diet[], removedIds: string[]) => Promise<boolean>;
  /** The screen's one open sheet, these five among them. */
  sheets: ActiveSheet<DietaryProfileSheet>;
};

export const DietaryRestrictionSelector: React.FC<
  DietaryRestrictionSelectorProps
> = ({
  existingRestrictions,
  onAdd,
  onRemove,
  onTakeOff,
  onChangeDiets,
  sheets,
}) => {
  const { t } = useTranslation('profile');

  // Saving states
  const [isSavingDiets, setIsSavingDiets] = useState(false);
  const [isSavingConstraints, setIsSavingConstraints] = useState(false);
  const [isSavingIntolerances, setIsSavingIntolerances] = useState(false);
  const [isSavingGoals, setIsSavingGoals] = useState(false);

  // Derive existing restrictions, split into lifestyle vs constraint diets
  const existingLifestyleRows = existingRestrictions.filter(
    r => r.diet && isLifestyleDiet(r.diet),
  );
  const currentLifestyleDiets = existingLifestyleRows.flatMap(r =>
    r.diet ? [r.diet] : [],
  );
  const existingConstraintRows = existingRestrictions.filter(
    r => r.diet && !isLifestyleDiet(r.diet),
  );
  const existingIntolerances = existingRestrictions.flatMap(r =>
    r.intolerance ? [r.intolerance] : [],
  );
  const existingHealthGoals = existingRestrictions.flatMap(r =>
    r.healthGoal ? [r.healthGoal] : [],
  );

  // Map existing restrictions to display items
  const existingLifestyleItems = existingLifestyleRows.flatMap(r =>
    r.diet ? [{ id: r.id, label: t(restrictionLabelKey(r)) }] : [],
  );

  const existingConstraintItems = existingConstraintRows.flatMap(r =>
    r.diet ? [{ id: r.id, label: t(restrictionLabelKey(r)) }] : [],
  );

  // An allergen or avoided food says how strict it is: the profile is where
  // the user checks what onboarding and the avoid sheet saved.
  const withSeverity = (name: string, severity: RestrictionSeverity) =>
    avoidedLabel(t, name, severity);

  const existingIntoleranceItems = existingRestrictions.flatMap(r =>
    r.intolerance
      ? [
          {
            id: r.id,
            label: withSeverity(t(restrictionLabelKey(r)), r.severity),
          },
        ]
      : [],
  );

  const existingGoalItems = existingRestrictions.flatMap(r =>
    r.healthGoal ? [{ id: r.id, label: t(restrictionLabelKey(r)) }] : [],
  );

  const avoidedFoods = existingRestrictions.flatMap(({ id, item, severity }) =>
    item ? [{ id, item, severity }] : [],
  );
  const existingAvoidItems = avoidedFoods.map(({ id, item, severity }) => ({
    id,
    label: withSeverity(item.name, severity),
  }));

  // Prepare available items for sheets. Lifestyle shows all options (including
  // the current pick) so the user can switch; constraints/intolerances/goals
  // exclude what's already added.
  const availableLifestyle = LIFESTYLE_DIETS.map(d => ({
    id: d.value,
    label: t(d.labelKey),
  }));

  const existingConstraintValues = existingConstraintRows.flatMap(r =>
    r.diet ? [r.diet] : [],
  );
  const availableConstraints = CONSTRAINT_DIETS.filter(
    d => !existingConstraintValues.includes(d.value),
  ).map(d => ({ id: d.value, label: t(d.labelKey) }));

  const availableIntolerances = INTOLERANCE_OPTIONS.filter(
    i => !existingIntolerances.includes(i.value),
  ).map(i => ({
    id: i.value,
    label: t(i.labelKey),
  }));

  const availableGoals = HEALTH_GOAL_OPTIONS.filter(
    h => !existingHealthGoals.includes(h.value),
  ).map(h => ({
    id: h.value,
    label: t(h.labelKey),
  }));

  // An avoided food picked again takes the new reason. The API answers an add
  // of a held food with the row as held, so the old row goes first.
  const handleAvoidFood = async (
    food: { id: string; name: string },
    severity: RestrictionSeverity,
  ) => {
    const held = avoidedFoods.find(({ item }) => item.id === food.id);
    if (held?.severity === severity) return true;
    if (held && !(await onTakeOff(held.id))) {
      alertService.alert(
        t('labels.error'),
        t('dietaryProfile.changeReasonFailed'),
      );
      return false;
    }
    const success = await onAdd([{ item: food.id }], severity, held?.id);
    if (!success) {
      alertService.alert(
        t('labels.error'),
        held
          ? t('dietaryProfile.reasonLostFood', { name: food.name })
          : t('dietaryProfile.addFoodFailed'),
      );
    }
    return success;
  };

  // Each save below already alerts when the mutation RESOLVES unsuccessfully.
  // This covers the other route — a throw — which the finalizer would otherwise
  // swallow, clearing the spinner with nothing shown. Same copy either way, so
  // the user sees one message for one failure however it arrived.
  const alertWriteFailed = (body: string) => (error: unknown) => {
    logger.error('Dietary restriction write threw', { error });
    alertService.alert(t('labels.error'), body);
  };

  // Save handlers
  // A tap replaces only the diet of its group it rules out: Vegan replaces
  // Vegetarian, Keto sits beside it.
  const toggleDiet = (selected: readonly Diet[], diet: Diet): Diet[] =>
    selected.includes(diet)
      ? selected.filter(held => held !== diet)
      : withDietPicked([...selected], diet);

  const handleSaveDiet = (selectedDietIds: Diet[]) => {
    const added = selectedDietIds.filter(
      diet => !currentLifestyleDiets.includes(diet),
    );
    const removedIds = existingLifestyleRows.flatMap(r =>
      r.diet && !selectedDietIds.includes(r.diet) ? [r.id] : [],
    );
    if (added.length === 0 && removedIds.length === 0) {
      sheets.close('diet');
      return;
    }

    void executeWriteWithFinally(
      async () => {
        const success = await onChangeDiets(added, removedIds);

        if (success) {
          sheets.close('diet');
        } else {
          alertService.alert(
            t('labels.error'),
            t('dietaryProfile.updateDietFailed'),
          );
        }
      },
      setIsSavingDiets,
      alertWriteFailed(t('dietaryProfile.updateDietFailed')),
    );
  };

  const handleSaveConstraints = (selectedConstraintIds: Diet[]) => {
    if (selectedConstraintIds.length === 0) {
      sheets.close('constraint');
      return;
    }

    void executeWriteWithFinally(
      async () => {
        const restrictions: RestrictionKind[] = selectedConstraintIds.map(
          diet => ({ diet }),
        );

        const success = await onAdd(restrictions, 'PREFERENCE');

        if (success) {
          sheets.close('constraint');
        } else {
          alertService.alert(
            t('labels.error'),
            t('dietaryProfile.addConstraintsFailed'),
          );
        }
      },
      setIsSavingConstraints,
      alertWriteFailed(t('dietaryProfile.addConstraintsFailed')),
    );
  };

  const handleSaveIntolerances = (selectedIntoleranceIds: Intolerance[]) => {
    if (selectedIntoleranceIds.length === 0) {
      sheets.close('intolerance');
      return;
    }

    void executeWriteWithFinally(
      async () => {
        const restrictions: RestrictionKind[] = selectedIntoleranceIds.map(
          intolerance => ({
            intolerance,
          }),
        );

        const success = await onAdd(restrictions, 'INTOLERANCE');

        if (success) {
          sheets.close('intolerance');
        } else {
          alertService.alert(
            t('labels.error'),
            t('dietaryProfile.addIntolerancesFailed'),
          );
        }
      },
      setIsSavingIntolerances,
      alertWriteFailed(t('dietaryProfile.addIntolerancesFailed')),
    );
  };

  const handleSaveGoals = (selectedGoalIds: HealthGoal[]) => {
    if (selectedGoalIds.length === 0) {
      sheets.close('goal');
      return;
    }

    void executeWriteWithFinally(
      async () => {
        const restrictions: RestrictionKind[] = selectedGoalIds.map(
          healthGoal => ({
            healthGoal,
          }),
        );

        const success = await onAdd(restrictions, 'GOAL');

        if (success) {
          sheets.close('goal');
        } else {
          alertService.alert(
            t('labels.error'),
            t('dietaryProfile.addGoalsFailed'),
          );
        }
      },
      setIsSavingGoals,
      alertWriteFailed(t('dietaryProfile.addGoalsFailed')),
    );
  };

  return (
    <View style={styles.container}>
      {/* Diet Section: one animal-food diet and one eating style */}
      <RestrictionSection
        title={t('labels.diet')}
        existingItems={existingLifestyleItems}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'diet' })}
        emptyMessage={t('dietaryProfile.dietEmpty')}
      />

      {/* Dietary Constraints Section (stackable) */}
      <RestrictionSection
        title={t('dietaryProfile.constraintsTitle')}
        existingItems={existingConstraintItems}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'constraint' })}
        emptyMessage={t('dietaryProfile.constraintsEmpty')}
      />

      {/* Intolerances Section */}
      <RestrictionSection
        title={t('labels.allergiesIntolerances')}
        existingItems={existingIntoleranceItems}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'intolerance' })}
        emptyMessage={t('dietaryProfile.intolerancesEmpty')}
      />

      {/* Health Goals Section */}
      <RestrictionSection
        title={t('dietaryProfile.goalsTitle')}
        existingItems={existingGoalItems}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'goal' })}
        emptyMessage={t('dietaryProfile.goalsEmpty')}
      />

      {/* Foods I Avoid Section: catalog foods, each covering its every kind */}
      <RestrictionSection
        title={t('dietaryProfile.avoidTitle')}
        existingItems={existingAvoidItems}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'avoid' })}
        emptyMessage={t('dietaryProfile.avoidEmpty')}
      />

      <MultiSelectChipSheet
        visible={sheets.active?.type === 'diet'}
        title={t('dietaryProfile.dietSheetTitle')}
        items={availableLifestyle}
        initialSelected={currentLifestyleDiets}
        toggle={toggleDiet}
        onClose={() => sheets.close('diet')}
        onDone={handleSaveDiet}
        loading={isSavingDiets}
      />

      {/* Dietary Constraints Selection Sheet */}
      <MultiSelectChipSheet
        visible={sheets.active?.type === 'constraint'}
        title={t('dietaryProfile.constraintsSheetTitle')}
        items={availableConstraints}
        initialSelected={[]}
        onClose={() => sheets.close('constraint')}
        onDone={handleSaveConstraints}
        loading={isSavingConstraints}
      />

      {/* Intolerance Selection Sheet */}
      <MultiSelectChipSheet
        visible={sheets.active?.type === 'intolerance'}
        title={t('dietaryProfile.intolerancesSheetTitle')}
        items={availableIntolerances}
        initialSelected={[]}
        onClose={() => sheets.close('intolerance')}
        onDone={handleSaveIntolerances}
        loading={isSavingIntolerances}
      />

      {/* Health Goal Selection Sheet */}
      <MultiSelectChipSheet
        visible={sheets.active?.type === 'goal'}
        title={t('dietaryProfile.goalsSheetTitle')}
        items={availableGoals}
        initialSelected={[]}
        onClose={() => sheets.close('goal')}
        onDone={handleSaveGoals}
        loading={isSavingGoals}
      />

      <AvoidFoodSheet
        visible={sheets.active?.type === 'avoid'}
        onDismiss={() => sheets.close('avoid')}
        avoided={
          new Map(avoidedFoods.map(({ item, severity }) => [item.id, severity]))
        }
        onPick={handleAvoidFood}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    gap: theme.layout.stackGap,
  },
}));
