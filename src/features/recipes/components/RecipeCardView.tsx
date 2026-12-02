import React from 'react';
import { IconButton, iconTargetSlack } from '#components/atoms/IconButton';
import { RowCard } from '#components/atoms/RowCard';
import { View } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ListItem } from '#components/molecules/ListItem';
import type { Icon } from '#components/atoms/Icon';

/** A trailing icon button on a recipe row. */
export interface RecipeCardAction {
  key: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  tone: React.ComponentProps<typeof Icon>['tone'];
  /** i18n key for the accessibility label, resolved here. */
  labelKey: TranslationKey;
  onPress: () => void;
}

interface RecipeCardViewProps {
  name: string;
  imageUrl?: string | null;
  /** Servings, or null to omit them. */
  servings: number | null;
  /** Total minutes, or null to omit the time entirely. */
  totalMinutes: number | null;
  onPress: () => void;
  actions?: RecipeCardAction[];
}

/**
 * The recipe row, with no knowledge of where its data came from. `MyRecipeCard`
 * and `SavedRecipeCard` are thin fragment readers over it.
 */
export const RecipeCardView: React.FC<RecipeCardViewProps> = ({
  name,
  imageUrl,
  servings,
  totalMinutes,
  onPress,
  actions,
}) => {
  const { t } = useTranslation();
  const meta = [
    servings != null ? t('labels.servingsCount', { count: servings }) : null,
    totalMinutes != null ? t('labels.min', { count: totalMinutes }) : null,
  ]
    .filter(part => part !== null)
    .join(' • ');

  return (
    <RowCard>
      <ListItem
        leftElement={<RowThumbnail uri={imageUrl} />}
        title={name}
        titleNumberOfLines={1}
        subtitle={meta || undefined}
        onPress={onPress}
        accessibilityLabel={name}
        trailingActions={
          actions?.length ? (
            <View style={styles.actions}>
              {actions.map(action => (
                <IconButton
                  key={action.key}
                  name={action.icon}
                  size="sm"
                  tone={action.tone}
                  onPress={action.onPress}
                  accessibilityLabel={t(action.labelKey)}
                />
              ))}
            </View>
          ) : undefined
        }
      />
    </RowCard>
  );
};

const styles = StyleSheet.create(theme => ({
  // Whole targets side by side, the run pulled by their slack at its ends.
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    margin: -iconTargetSlack(theme, 'sm'),
  },
}));
