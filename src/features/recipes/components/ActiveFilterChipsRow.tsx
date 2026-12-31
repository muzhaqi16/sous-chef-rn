import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Pressable } from '#components/atoms/themedComponents';
import { Text } from '#components/atoms/Text';
import { Icon } from '#components/atoms/Icon';
import {
  activeFilterList,
  type RecipeFilters,
  type RemovableFilterKind,
} from '#features/recipes/utils/recipeFilterOptions';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { Chip } from '#components/molecules/Chip';

interface ActiveFilterChipsRowProps {
  filters: RecipeFilters;
  onRemoveFilter: (kind: RemovableFilterKind, value?: string) => void;
  onClearAll: () => void;
}

/**
 * The filters currently applied to recipe searches. Dietary-profile filters are
 * auto-applied silently, so this row is the visible answer to "why am I getting
 * so few results?". Collapsed to a summary until tapped.
 */
export const ActiveFilterChipsRow: React.FC<ActiveFilterChipsRowProps> = ({
  filters,
  onRemoveFilter,
  onClearAll,
}) => {
  const { t } = useTranslation('recipes');
  const [expanded, setExpanded] = useState(false);

  const chips = activeFilterList(filters, t);
  if (chips.length === 0) return null;

  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.summaryRow, pressed && styles.pressed]}
        onPress={() => setExpanded(prev => !prev)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={t('recipes.filtersActiveSummary', {
          count: chips.length,
        })}
        testID={recipesTestIDs.activeFiltersSummary}
      >
        <Icon name="options-outline" size="2xsPlus" tone="primary" />
        <Text role="label" tone="secondary">
          {t('recipes.filtersActiveSummary', { count: chips.length })}
        </Text>
        <ExpandChevron expanded={expanded} size="2xsPlus" />
      </Pressable>
      {expanded ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {chips.map(chip => (
            <Chip
              key={chip.key}
              label={chip.label}
              removable
              onPress={() => onRemoveFilter(chip.kind, chip.value)}
              accessibilityLabel={t('recipes.removeFilterA11y', {
                filter: chip.label,
              })}
            />
          ))}
          <Pressable
            style={({ pressed }) => [
              styles.clearAllButton,
              pressed && styles.pressed,
            ]}
            onPress={onClearAll}
            accessibilityRole="button"
            accessibilityLabel={t('recipeFilters.clearAllA11y')}
          >
            <Text role="label" tone="secondary">
              {t('labels.clear')}
            </Text>
          </Pressable>
        </ScrollView>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: theme.spacing.xs,
    paddingVertical: theme.spacing.xs,
    paddingHorizontal: theme.spacing.base,
  },
  scrollContent: {
    paddingHorizontal: theme.spacing.base,
    paddingBottom: theme.spacing.xs,
    gap: theme.spacing.sm,
    alignItems: 'center',
  },
  clearAllButton: {
    paddingVertical: theme.spacing.xs,
    paddingHorizontal: theme.spacing.sm,
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
}));
