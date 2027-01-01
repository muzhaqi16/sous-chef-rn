import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { RestrictionSection } from '#features/profile/components/RestrictionSection/RestrictionSection';
import { MultiSelectChipSheet } from '#components/organisms/MultiSelectChipSheet/MultiSelectChipSheet';
import { AvoidFoodSheet } from '#features/profile/ui/AvoidFoodSheet';
import type { useRestrictionEdits } from '#features/profile/hooks/useRestrictionEdits';
import {
  restrictionSections,
  type SectionRestriction,
} from '#features/profile/utils/restrictionSections';
import { withDietToggled } from '#domain/dietary';
import type { ActiveSheet } from '#hooks/ui/useActiveSheet';
import { useOpening } from '#hooks/ui/useOpening';

/** The sheets Dietary Profile opens, one at a time. */
export type DietaryProfileSheet =
  | { type: 'diet' }
  | { type: 'goal' }
  | { type: 'avoid' }
  | { type: 'dislike' }
  | { type: 'cookingPreferences' }
  | { type: 'macroTargets' };

interface DietaryRestrictionSelectorProps {
  restrictions: readonly SectionRestriction[];
  edits: ReturnType<typeof useRestrictionEdits>;
  /** The screen's one open sheet, these three among them. */
  sheets: ActiveSheet<DietaryProfileSheet>;
}

/** What the person eats by, avoids and aims for; each sheet closes on Done. */
export const DietaryRestrictionSelector: React.FC<
  DietaryRestrictionSelectorProps
> = ({
  restrictions,
  edits: { saveDiets, saveGoals, saveAvoided, confirmRemove },
  sheets,
}) => {
  const { t } = useTranslation('profile');
  const sections = restrictionSections(restrictions, t);
  const isPickingDiets = sheets.active?.type === 'diet';
  // A save compares with what the sheet showed, never with what has synced since.
  const dietOpening = useOpening(isPickingDiets, sections.diet.shown);

  return (
    <View style={styles.container}>
      {/* One animal-food diet and one eating style, with any that stack */}
      <RestrictionSection
        title={t('labels.diet')}
        existingItems={sections.diet.held}
        onRemove={confirmRemove}
        onAddPress={() => sheets.open({ type: 'diet' })}
        emptyMessage={t('dietaryProfile.dietEmpty')}
      />
      <RestrictionSection
        title={t('dietaryProfile.avoidListTitle')}
        existingItems={sections.avoid.held}
        onRemove={confirmRemove}
        onAddPress={() => sheets.open({ type: 'avoid' })}
        emptyMessage={t('dietaryProfile.avoidEmpty')}
      />
      <RestrictionSection
        title={t('dietaryProfile.goalsTitle')}
        existingItems={sections.goal.held}
        onRemove={confirmRemove}
        onAddPress={() => sheets.open({ type: 'goal' })}
        emptyMessage={t('dietaryProfile.goalsEmpty')}
      />

      <MultiSelectChipSheet
        visible={isPickingDiets}
        title={t('dietaryProfile.dietSheetTitle')}
        items={sections.diet.offered}
        initialSelected={sections.diet.picked}
        toggle={withDietToggled}
        onClose={() => sheets.close('diet')}
        onDone={picked => {
          sheets.close('diet');
          void saveDiets(picked, dietOpening?.payload ?? []);
        }}
      />
      <AvoidFoodSheet
        visible={sheets.active?.type === 'avoid'}
        onDismiss={() => sheets.close('avoid')}
        avoided={sections.avoid.avoided}
        withAllergens
        onDone={(given, shown) => {
          void saveAvoided(given, shown);
        }}
      />
      <MultiSelectChipSheet
        visible={sheets.active?.type === 'goal'}
        title={t('dietaryProfile.goalsSheetTitle')}
        items={sections.goal.offered}
        initialSelected={[]}
        onClose={() => sheets.close('goal')}
        onDone={picked => {
          sheets.close('goal');
          void saveGoals(picked);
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
