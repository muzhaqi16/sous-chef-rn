import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { StyleSheet } from 'react-native-unistyles';
import { SectionHeader } from '#components/atoms/SectionHeader';
import type { RecipeStep } from '#entities/recipe/domain/recipe';
import { headingAt } from '#features/recipes/domain/recipeSteps';

interface RecipeInstructionsProps {
  /** The steps in order, as the server numbers them. */
  instructions: readonly RecipeStep[] | null | undefined;
}

const Step: React.FC<{ num: number; text: string }> = ({ num, text }) => (
  <View style={styles.instructionStep}>
    <Text role="bodyStrong" style={styles.stepNumber}>
      {num}.
    </Text>
    <Text role="body" style={styles.stepText}>
      {text}
    </Text>
  </View>
);

export const RecipeInstructions: React.FC<RecipeInstructionsProps> = ({
  instructions,
}) => {
  const { t } = useTranslation('recipes');
  if (!instructions || instructions.length === 0) return null;

  return (
    <View>
      <SectionHeader style={styles.sectionTitleSpacing}>
        {t('recipes.instructions')}
      </SectionHeader>
      <View style={styles.steps}>
        {instructions.map((step, index) => {
          const heading = headingAt(instructions, index);
          return (
            <React.Fragment key={step.number}>
              {heading ? (
                <SectionHeader variant="overline">{heading}</SectionHeader>
              ) : null}
              <Step num={step.number} text={step.text} />
            </React.Fragment>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  steps: {
    gap: theme.spacing.md,
  },
  instructionStep: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  stepNumber: {
    color: theme.colors.primaryText,
    minWidth: 24,
  },
  stepText: {
    flex: 1,
    color: theme.colors.textPrimary,
  },
  sectionTitleSpacing: {
    marginBottom: theme.spacing.sm,
  },
}));
