import React from 'react';
import { View, type ViewInstance } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { IconButton } from '#components/atoms/IconButton';
import { Text } from '#components/atoms/Text';
import { useTranslation } from '#i18n';

interface RecipeDiscoveryHeaderProps {
  /** Ideas from the pantry's ingredients, else random ones. */
  fromPantry: boolean;
  /** A read in flight: the refresh waits for it. */
  busy: boolean;
  onRefresh: () => void;
  /** `useMeasuredRect`'s, for the one copy a spotlight points at. */
  measured?: {
    ref: React.RefObject<ViewInstance | null>;
    measure: () => void;
  };
}

/** The heading over the suggested recipes, with their refresh. */
export const RecipeDiscoveryHeader: React.FC<RecipeDiscoveryHeaderProps> = ({
  fromPantry,
  busy,
  onRefresh,
  measured,
}) => {
  const { t } = useTranslation();
  return (
    <View
      ref={measured?.ref}
      collapsable={false}
      onLayout={measured?.measure}
      style={styles.header}
    >
      <View style={styles.titleRow}>
        <Text role="heading" accessibilityRole="header" style={styles.title}>
          {fromPantry
            ? t('recipes.basedOnPantry')
            : t('recipes.needInspiration')}
        </Text>
        <IconButton
          name="refresh"
          size="sm"
          tone={busy ? 'textSecondary' : 'primary'}
          onPress={onRefresh}
          accessibilityLabel={t('recipes.refreshSuggestions')}
          accessibilityRole="button"
          disabled={busy}
          filled={{ size: 'md', tone: 'background' }}
          pulled
        />
      </View>
      <Text role="caption" tone="secondary">
        {fromPantry
          ? t('recipes.recipesYouCanMake')
          : t('recipes.recipeIdeasToTry')}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  // On the rows' inset, so its text lines up with theirs; the subtitle takes
  // the card's whole width under the heading and its refresh.
  header: {
    paddingHorizontal: theme.layout.rowInsetHorizontal,
    paddingVertical: theme.layout.rowInset,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  title: {
    flex: 1,
  },
}));
