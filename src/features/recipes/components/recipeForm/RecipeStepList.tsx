import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { headingAt } from '#features/recipes/domain/recipeSteps';
import type { StepFormState } from '#features/recipes/types';
import { Text } from '#components/atoms/Text';
import {
  RecipeFormSection,
  type RecipeFormSectionProps,
} from './RecipeFormSection';

interface RecipeStepListProps extends RecipeFormSectionProps {
  steps: StepFormState[];
  onEditStep: (step: StepFormState) => void;
  onRemoveStep: (id: string) => void;
  onAddStep: () => void;
}

export const RecipeStepList: React.FC<RecipeStepListProps> = ({
  steps,
  onEditStep,
  onRemoveStep,
  onAddStep,
  error,
  ref,
}) => {
  const { t } = useTranslation('recipes');
  return (
    <RecipeFormSection
      ref={ref}
      title={t('recipes.instructionsCount', { count: steps.length })}
      error={error}
    >
      {steps.map((step, index) => {
        const heading = headingAt(steps, index);
        return (
          <React.Fragment key={step.id}>
            {heading ? (
              <SectionHeader variant="overline" style={styles.heading}>
                {heading}
              </SectionHeader>
            ) : null}
            {/* Remove sits beside the edit press, never in it: a press is one
                accessible element, which would swallow the button. */}
            <View style={styles.stepRow}>
              <AppPressable
                onPress={() => onEditStep(step)}
                style={styles.stepPress}
              >
                <View style={styles.stepNumber}>
                  <Text role="label" style={styles.stepNumberText}>
                    {index + 1}
                  </Text>
                </View>
                <Text role="body" style={styles.stepText} numberOfLines={2}>
                  {step.instruction || t('recipes.tapToAddInstruction')}
                </Text>
              </AppPressable>
              <IconButton
                name="close-circle"
                size="sm"
                tone="error"
                onPress={() => onRemoveStep(step.id)}
                accessibilityLabel={t('a11y.removeNamed', {
                  name: step.instruction,
                })}
                pulled
              />
            </View>
          </React.Fragment>
        );
      })}
      <AppPressable onPress={onAddStep} style={styles.addButton}>
        <Icon name="add-circle-outline" size="sm" tone="primary" />
        <Text role="bodyStrong" tone="accent" style={styles.addText}>
          {t('recipes.addStep')}
        </Text>
      </AppPressable>
    </RecipeFormSection>
  );
};

const styles = StyleSheet.create(theme => ({
  heading: {
    marginTop: theme.spacing.sm,
    marginBottom: theme.spacing.xs,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    marginBottom: theme.spacing.xs,
  },
  stepPress: {
    flex: 1,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    paddingLeft: theme.spacing.md,
  },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: theme.spacing.sm,
  },
  stepNumberText: {
    color: theme.colors.onPrimary,
  },
  stepText: {
    flex: 1,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    borderStyle: 'dashed',
    marginTop: theme.spacing.sm,
  },
  addText: {
    marginLeft: theme.spacing.sm,
  },
}));
