import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import type { StepFormState } from '#features/recipes/types';
import { Text } from '#components/atoms/Text';
import { SectionHeader } from '#components/atoms/SectionHeader';

interface RecipeStepListProps {
  steps: StepFormState[];
  onEditStep: (step: StepFormState) => void;
  onRemoveStep: (id: string) => void;
  onAddStep: () => void;
  /** The section's own refusal — an empty list, or a blank entry in it. */
  error?: string;
}

export const RecipeStepList: React.FC<RecipeStepListProps> = ({
  steps,
  onEditStep,
  onRemoveStep,
  onAddStep,
  error,
}) => {
  const { t } = useTranslation('recipes');
  return (
    <View>
      <SectionHeader variant="title" style={styles.sectionTitle}>
        {t('recipes.instructionsCount', { count: steps.length })}
      </SectionHeader>
      {steps.map((step, index) => (
        // Remove sits beside the edit press, never in it: a press is one
        // accessible element, which would swallow the button.
        <View key={step.id} style={styles.stepRow}>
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
      ))}
      <AppPressable onPress={onAddStep} style={styles.addButton}>
        <Icon name="add-circle-outline" size="sm" tone="primary" />
        <Text role="bodyStrong" tone="accent" style={styles.addText}>
          {t('recipes.addStep')}
        </Text>
      </AppPressable>
      {!!error && (
        <Text role="error" tone="error" style={styles.sectionError}>
          {error}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  sectionTitle: {
    marginBottom: theme.spacing.sm,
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
  sectionError: {
    marginTop: theme.spacing.xs,
  },
  addText: {
    marginLeft: theme.spacing.sm,
  },
}));
