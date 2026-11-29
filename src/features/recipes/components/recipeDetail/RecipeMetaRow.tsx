import React from 'react';
import { View, type ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslateFn } from '#i18n';
import { Icon, type IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import {
  Pressable,
  SuccessActivityIndicator,
} from '#components/atoms/themedComponents';
import type { RecipeDisplayData } from '#features/recipes/hooks/useRecipeData';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { formatMonthDayYear } from '#utils/formatters/date';

/** The cooking history in one line, or the offer to mark a first cook. */
function cookedSummary(
  count: number,
  lastCookedAt: string | null,
  t: TranslateFn,
): string {
  if (count === 0) return t('recipes.markCooked');
  if (!lastCookedAt) return t('recipes.cookedCount', { count });
  return t('recipes.cookedSummary', {
    count,
    date: formatMonthDayYear(new Date(lastCookedAt)),
  });
}

function MetaItem({ icon, children }: { icon: IconName; children: string }) {
  return (
    <View style={styles.item}>
      <Icon name={icon} size="2xsPlus" tone="textSecondary" />
      <Text role="caption" tone="secondary">
        {children}
      </Text>
    </View>
  );
}

/** A recipe's cooking history, and the control that marks a cook. */
interface RecipeCooking {
  count: number;
  lastCookedAt: string | null;
  marking: boolean;
  onMark: () => void;
}

interface RecipeMetaRowProps {
  recipe: RecipeDisplayData;
  /** Left out where the recipe is only shown, as in a preview. */
  cooking?: RecipeCooking;
}

/** Servings, time and health, and the cooking history that marks a cook. */
export const RecipeMetaRow: React.FC<RecipeMetaRowProps> = ({
  recipe,
  cooking,
}) => {
  const { t } = useTranslation();
  const healthScore =
    recipe.healthScore != null && !isNaN(recipe.healthScore)
      ? recipe.healthScore
      : null;
  // An empty row would still take a gap in the screen's stack.
  if (
    recipe.servings == null &&
    !recipe.readyInMinutes &&
    healthScore === null &&
    !cooking
  ) {
    return null;
  }

  return (
    <View style={styles.row}>
      {recipe.servings != null && (
        <MetaItem icon="restaurant-outline">
          {t('labels.servingsCount', { count: recipe.servings })}
        </MetaItem>
      )}
      {!!recipe.readyInMinutes && (
        <MetaItem icon="time-outline">
          {t('labels.min', { count: recipe.readyInMinutes })}
        </MetaItem>
      )}
      {healthScore !== null && (
        <MetaItem icon="leaf-outline">
          {t('recipes.percentHealthy', {
            percent: Math.round(healthScore),
          })}
        </MetaItem>
      )}
      {/* Any recipe can be cooked; only a saved one keeps a count. */}
      {cooking ? <CookedControl cooking={cooking} /> : null}
    </View>
  );
};

function CookedControl({ cooking }: { cooking: RecipeCooking }) {
  const { t } = useTranslation();
  const cooked = cooking.count > 0;
  return (
    <Pressable
      style={({ pressed }) => [styles.cooked, pressed && styles.pressed]}
      onPress={cooking.onMark}
      disabled={cooking.marking}
      accessibilityRole="button"
      testID={recipesTestIDs.markCookedButton}
    >
      {cooking.marking ? (
        <SuccessActivityIndicator size="small" />
      ) : (
        <>
          <Icon
            name={cooked ? 'checkmark-circle' : 'checkmark-circle-outline'}
            size="2xsPlus"
            tone={cooked ? 'success' : 'textSecondary'}
          />
          <Text role="caption" tone={cooked ? 'success' : 'secondary'}>
            {cookedSummary(cooking.count, cooking.lastCookedAt, t)}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create(theme => {
  const item = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  } satisfies ViewStyle;
  return {
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: theme.spacing.md,
      rowGap: theme.spacing.xs,
    },
    item,
    // The one control in the row is a whole target at the platform floor.
    cooked: { ...item, minHeight: theme.sizes.touchTarget.min },
    pressed: {
      opacity: 0.7,
    },
  };
});
