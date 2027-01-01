import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import {
  RestrictionSection,
  type RestrictionSectionItem,
} from '#features/profile/components/RestrictionSection/RestrictionSection';
import { MultiSelectChipSheet } from '#components/organisms/MultiSelectChipSheet/MultiSelectChipSheet';
import { AvoidFoodSheet } from '#features/profile/ui/AvoidFoodSheet';
import {
  useRestrictionSaves,
  type RestrictionWrites,
} from '#features/profile/hooks/useRestrictionSaves';
import {
  lifestyleDietsOf,
  restrictionSections,
  type SectionRestriction,
} from '#features/profile/utils/restrictionSections';
import { withDietToggled } from '#domain/dietary';
import type { ActiveSheet } from '#hooks/ui/useActiveSheet';

/** The sheets Dietary Profile opens, one at a time. */
export type DietaryProfileSheet =
  | { type: 'diet' }
  | { type: 'constraint' }
  | { type: 'intolerance' }
  | { type: 'goal' }
  | { type: 'avoid' }
  | { type: 'dislike' }
  | { type: 'cookingPreferences' }
  | { type: 'macroTargets' };

type DietaryRestrictionSelectorProps = RestrictionWrites & {
  existingRestrictions: readonly SectionRestriction[];
  onRemove: (item: RestrictionSectionItem) => void;
  /** The screen's one open sheet, these five among them. */
  sheets: ActiveSheet<DietaryProfileSheet>;
};

export const DietaryRestrictionSelector: React.FC<
  DietaryRestrictionSelectorProps
> = ({
  existingRestrictions,
  onAdd,
  onChangeSeverity,
  onRemove,
  onChangeDiets,
  sheets,
}) => {
  const { t } = useTranslation('profile');

  const sections = restrictionSections(existingRestrictions, t);
  const {
    saving,
    saveDiets,
    saveConstraints,
    saveIntolerances,
    saveGoals,
    avoidFood,
  } = useRestrictionSaves({
    restrictions: existingRestrictions,
    onAdd,
    onChangeSeverity,
    onChangeDiets,
    onSaved: sheets.close,
  });

  return (
    <View style={styles.container}>
      {/* Diet Section: one animal-food diet and one eating style */}
      <RestrictionSection
        title={t('labels.diet')}
        existingItems={sections.diet.held}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'diet' })}
        emptyMessage={t('dietaryProfile.dietEmpty')}
      />

      {/* Dietary Constraints Section (stackable) */}
      <RestrictionSection
        title={t('dietaryProfile.constraintsTitle')}
        existingItems={sections.constraint.held}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'constraint' })}
        emptyMessage={t('dietaryProfile.constraintsEmpty')}
      />

      {/* Intolerances Section */}
      <RestrictionSection
        title={t('labels.allergiesIntolerances')}
        existingItems={sections.intolerance.held}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'intolerance' })}
        emptyMessage={t('dietaryProfile.intolerancesEmpty')}
      />

      {/* Health Goals Section */}
      <RestrictionSection
        title={t('dietaryProfile.goalsTitle')}
        existingItems={sections.goal.held}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'goal' })}
        emptyMessage={t('dietaryProfile.goalsEmpty')}
      />

      {/* Foods I Avoid Section: catalog foods, each covering its every kind */}
      <RestrictionSection
        title={t('dietaryProfile.avoidTitle')}
        existingItems={sections.avoid.held}
        onRemove={onRemove}
        onAddPress={() => sheets.open({ type: 'avoid' })}
        emptyMessage={t('dietaryProfile.avoidEmpty')}
      />

      <MultiSelectChipSheet
        visible={sheets.active?.type === 'diet'}
        title={t('dietaryProfile.dietSheetTitle')}
        items={sections.diet.offered}
        initialSelected={lifestyleDietsOf(existingRestrictions)}
        toggle={withDietToggled}
        onClose={() => sheets.close('diet')}
        onDone={saveDiets}
        loading={saving.diet}
      />

      {/* Dietary Constraints Selection Sheet */}
      <MultiSelectChipSheet
        visible={sheets.active?.type === 'constraint'}
        title={t('dietaryProfile.constraintsSheetTitle')}
        items={sections.constraint.offered}
        initialSelected={[]}
        onClose={() => sheets.close('constraint')}
        onDone={saveConstraints}
        loading={saving.constraint}
      />

      {/* Intolerance Selection Sheet */}
      <MultiSelectChipSheet
        visible={sheets.active?.type === 'intolerance'}
        title={t('dietaryProfile.intolerancesSheetTitle')}
        items={sections.intolerance.offered}
        initialSelected={[]}
        onClose={() => sheets.close('intolerance')}
        onDone={saveIntolerances}
        loading={saving.intolerance}
      />

      {/* Health Goal Selection Sheet */}
      <MultiSelectChipSheet
        visible={sheets.active?.type === 'goal'}
        title={t('dietaryProfile.goalsSheetTitle')}
        items={sections.goal.offered}
        initialSelected={[]}
        onClose={() => sheets.close('goal')}
        onDone={saveGoals}
        loading={saving.goal}
      />

      <AvoidFoodSheet
        visible={sheets.active?.type === 'avoid'}
        onDismiss={() => sheets.close('avoid')}
        avoided={sections.avoid.reasons}
        onPick={(food, severity) => {
          void avoidFood(food, severity);
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    gap: theme.layout.stackGap,
  },
}));
