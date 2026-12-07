import React, { useState } from 'react';
import { View } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { Chip } from '#components/molecules/Chip';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Sheet } from '#components/templates/Sheet';
import { useOpening } from '#hooks/ui/useOpening';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import type { Diet } from '#graphql/generated/schemaTypes';
import { withDietPicked } from '#domain/dietary';
import {
  type RecipeFilters,
  DEFAULT_FILTERS,
  LIFESTYLE_DIET_OPTIONS,
  CONSTRAINT_DIET_OPTIONS,
  INTOLERANCE_OPTIONS,
  MEAL_TYPES,
} from '#features/recipes/utils/recipeFilterOptions';

const COOK_TIMES = [15, 30, 45, 60];

// ── Props ──

interface RecipeFilterSheetProps {
  visible: boolean;
  /** Close the sheet (parent flips its `visible` state to false). */
  onRequestClose: () => void;
  activeFilters: RecipeFilters;
  /** Commits a changed filter set; the parent re-runs the active search. */
  onApplyFilters: (next: RecipeFilters) => void;
  onSheetChange: (index: number) => void;
  isIngredientSearch?: boolean;
}

// ── Component ──

export const RecipeFilterSheet: React.FC<RecipeFilterSheetProps> = ({
  visible,
  onRequestClose,
  activeFilters,
  onApplyFilters,
  onSheetChange,
  isIngredientSearch = false,
}) => {
  const { t } = useTranslation();
  // Null until the first opening, so nothing renders before one.
  const opening = useOpening(visible);

  // Chip toggles stay local, committed on close. The draft belongs to one
  // opening: the next starts from the committed filters, while a snap change
  // keeps it.
  const [draft, setDraft] = useState<{
    opening: number;
    filters: RecipeFilters;
  } | null>(null);
  const draftFilters =
    draft && draft.opening === opening?.id ? draft.filters : activeFilters;
  const setDraftFilters = (
    next: RecipeFilters | ((prev: RecipeFilters) => RecipeFilters),
  ) => {
    if (!opening) return;
    setDraft({
      opening: opening.id,
      filters: typeof next === 'function' ? next(draftFilters) : next,
    });
  };

  const hasDraftChanges =
    draftFilters.diet.length !== activeFilters.diet.length ||
    draftFilters.intolerances.length !== activeFilters.intolerances.length ||
    draftFilters.mealType !== activeFilters.mealType ||
    draftFilters.maxReadyTime !== activeFilters.maxReadyTime ||
    draftFilters.diet.some(d => !activeFilters.diet.includes(d)) ||
    draftFilters.intolerances.some(
      i => !activeFilters.intolerances.includes(i),
    );

  const handleChange = (index: number) => {
    if (index < 0 && hasDraftChanges) onApplyFilters(draftFilters);
    onSheetChange(index);
  };

  // A pick replaces only the diet of its group it rules out (Vegan replaces
  // Vegetarian; Keto sits beside it); constraints stack.
  const toggleDiet = (value: Diet) => {
    setDraftFilters(prev => ({
      ...prev,
      diet: prev.diet.includes(value)
        ? prev.diet.filter(d => d !== value)
        : withDietPicked(prev.diet, value),
    }));
  };

  return (
    <Sheet
      visible={visible}
      title={t('recipeFilters.title')}
      onDismiss={onRequestClose}
      snapPoints={['75%', '90%']}
      onChange={handleChange}
      actions={[
        {
          label: t('labels.clear'),
          variant: 'secondary',
          onPress: () => setDraftFilters(DEFAULT_FILTERS),
          accessibilityLabel: t('recipeFilters.clearAllA11y'),
        },
        {
          icon: hasDraftChanges
            ? 'checkmark-circle'
            : 'checkmark-circle-outline',
          tone: 'primary',
          onPress: onRequestClose,
          accessibilityLabel: t('recipeFilters.applyA11y'),
        },
      ]}
    >
      {opening ? (
        <>
          {isIngredientSearch ? (
            <View style={styles.infoBanner}>
              <View style={styles.infoBannerIconCircle}>
                <Icon name="information-circle" size="xs" tone="onPrimary" />
              </View>
              <Text role="label" style={styles.infoBannerTitle}>
                {t('recipeFilters.infoBanner')}
              </Text>
            </View>
          ) : null}
          <View style={styles.sections}>
            {/* Diet Filter */}
            <View>
              <Text
                role="heading"
                accessibilityRole="header"
                style={styles.filterSectionTitle}
              >
                {t('labels.diet')}
              </Text>

              <Text
                role="caption"
                tone="secondary"
                style={styles.filterSectionSubtitle}
              >
                {t('recipeFilters.dietLifestyleLabel')}
              </Text>
              <View style={styles.chipRow}>
                {LIFESTYLE_DIET_OPTIONS.map(diet => {
                  const isSelected = draftFilters.diet.includes(diet.value);
                  return (
                    <Chip
                      key={diet.value}
                      label={t(diet.labelKey)}
                      selected={isSelected}
                      onPress={() => toggleDiet(diet.value)}
                    />
                  );
                })}
              </View>

              <Text
                role="caption"
                tone="secondary"
                style={styles.filterSubGroupLabel}
              >
                {t('recipeFilters.dietConstraintsLabel')}
              </Text>
              <View style={styles.chipRow}>
                {CONSTRAINT_DIET_OPTIONS.map(diet => {
                  const isSelected = draftFilters.diet.includes(diet.value);
                  return (
                    <Chip
                      key={diet.value}
                      label={t(diet.labelKey)}
                      selected={isSelected}
                      onPress={() => toggleDiet(diet.value)}
                    />
                  );
                })}
              </View>
            </View>

            {/* Intolerances Filter */}
            <View>
              <Text
                role="heading"
                accessibilityRole="header"
                style={styles.filterSectionTitle}
              >
                {t('labels.allergiesIntolerances')}
              </Text>
              <Text
                role="caption"
                tone="secondary"
                style={styles.filterSectionSubtitle}
              >
                {t('recipeFilters.selectAllThatApply')}
              </Text>
              <View style={styles.checkboxGrid}>
                {INTOLERANCE_OPTIONS.map(intolerance => {
                  const isSelected = draftFilters.intolerances.includes(
                    intolerance.value,
                  );
                  return (
                    <AppPressable
                      key={intolerance.value}
                      style={styles.checkboxItem}
                      onPress={() =>
                        setDraftFilters(prev => ({
                          ...prev,
                          intolerances: isSelected
                            ? prev.intolerances.filter(
                                i => i !== intolerance.value,
                              )
                            : [...prev.intolerances, intolerance.value],
                        }))
                      }
                    >
                      <Icon
                        name={isSelected ? 'checkbox' : 'square-outline'}
                        size="md"
                        tone={isSelected ? 'primary' : 'textSecondary'}
                      />
                      <Text role="caption" style={styles.checkboxText}>
                        {t(intolerance.labelKey)}
                      </Text>
                    </AppPressable>
                  );
                })}
              </View>
            </View>

            {/* Meal Type Filter */}
            <View>
              <Text
                role="heading"
                accessibilityRole="header"
                style={styles.filterSectionTitle}
              >
                {t('labels.mealType')}
              </Text>
              <Text
                role="caption"
                tone="secondary"
                style={styles.filterSectionSubtitle}
              >
                {t('recipeFilters.selectOne')}
              </Text>
              <View style={styles.chipRow}>
                {MEAL_TYPES.map(type => {
                  const isSelected = draftFilters.mealType === type.value;
                  return (
                    <Chip
                      key={type.value}
                      label={t(type.labelKey)}
                      selected={isSelected}
                      onPress={() =>
                        setDraftFilters(prev => ({
                          ...prev,
                          mealType:
                            prev.mealType === type.value ? null : type.value,
                        }))
                      }
                    />
                  );
                })}
              </View>
            </View>

            {/* Max Cook Time Filter */}
            <View>
              <Text
                role="heading"
                accessibilityRole="header"
                style={styles.filterSectionTitle}
              >
                {t('labels.maxCookTime')}
              </Text>
              <Text
                role="caption"
                tone="secondary"
                style={styles.filterSectionSubtitle}
              >
                {t('recipeFilters.selectOne')}
              </Text>
              <View style={styles.chipRow}>
                {COOK_TIMES.map(minutes => {
                  const isSelected = draftFilters.maxReadyTime === minutes;
                  return (
                    <Chip
                      key={minutes}
                      label={t('recipeFilters.cookTimeOption', { minutes })}
                      selected={isSelected}
                      onPress={() =>
                        setDraftFilters(prev => ({
                          ...prev,
                          maxReadyTime:
                            prev.maxReadyTime === minutes ? null : minutes,
                        }))
                      }
                    />
                  );
                })}
              </View>
            </View>
          </View>
        </>
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  sections: { gap: theme.layout.sectionGap },
  filterSectionTitle: {
    marginBottom: theme.spacing.xs,
  },
  filterSectionSubtitle: {
    marginBottom: theme.spacing.md,
  },
  filterSubGroupLabel: {
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
    justifyContent: 'flex-start',
  },
  checkboxGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  checkboxItem: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '48%',
    paddingVertical: theme.spacing.sm,
  },
  checkboxText: {
    marginLeft: theme.spacing.sm,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primaryLight,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    paddingVertical: theme.spacing.smPlus,
    paddingHorizontal: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  infoBannerIconCircle: {
    width: 28,
    height: 28,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBannerTitle: {
    flex: 1,
  },
}));
