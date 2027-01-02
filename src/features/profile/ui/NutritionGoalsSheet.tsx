import React from 'react';
import { useTranslation } from '#i18n';
import { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import { MacroTargetsSheet } from '#features/profile/components/MacroTargetsSheet/MacroTargetsSheet';

interface NutritionGoalsSheetProps {
  visible: boolean;
  onClose: () => void;
}

/** The person's daily nutrition goals, set over the screen that shows them. */
export const NutritionGoalsSheet: React.FC<NutritionGoalsSheetProps> = ({
  visible,
  onClose,
}) => {
  const { t } = useTranslation('profile');
  const { profile, updateDietaryProfile } = useDietaryProfile();

  return (
    <MacroTargetsSheet
      visible={visible}
      onClose={onClose}
      onSave={goals => {
        onClose();
        void updateDietaryProfile(goals, t('macroTargets.updateFailed'));
      }}
      initialValues={{
        calorieTarget: profile?.calorieTarget,
        proteinTarget: profile?.proteinTarget,
        carbsTarget: profile?.carbsTarget,
        fatTarget: profile?.fatTarget,
      }}
    />
  );
};
