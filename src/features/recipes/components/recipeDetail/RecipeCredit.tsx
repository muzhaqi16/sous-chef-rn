import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { Pressable } from '#components/atoms/themedComponents';
import { recipeCredit } from '#features/recipes/utils/recipePageText';

interface RecipeCreditProps {
  author?: string;
  sourceName?: string;
  sourceUrl?: string;
  onOpenSource: () => void;
}

/**
 * A recipe's only credit, at the foot of its page: who wrote it and where it
 * came from, linking to the original when there is one.
 */
export const RecipeCredit: React.FC<RecipeCreditProps> = ({
  author,
  sourceName,
  sourceUrl,
  onOpenSource,
}) => {
  const { t } = useTranslation('recipes');
  const credit = recipeCredit({ author, sourceName, sourceUrl }, t);
  if (!credit) return null;
  const { lines, url } = credit;

  return (
    <Pressable
      style={({ pressed }) => [
        styles.credit,
        !!url && pressed && { opacity: 0.7 },
      ]}
      onPress={onOpenSource}
      disabled={!url}
    >
      {lines.map(line => (
        <Text key={line} role="caption" style={styles.creditText}>
          {line}
        </Text>
      ))}
      {!!url && (
        <View style={styles.viewOriginalLink}>
          <Text role="label" style={styles.viewOriginalText}>
            {t('recipes.viewOriginalRecipe')}
          </Text>
          <Icon name="open-outline" size="2xsPlus" tone="primary" />
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create(theme => ({
  credit: {
    gap: theme.spacing.xs,
    paddingTop: theme.spacing.md,
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.border,
  },
  creditText: {
    color: theme.colors.textSecondary,
    fontStyle: 'italic',
    textAlign: 'center',
  },
  viewOriginalLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    marginTop: theme.spacing.xs,
  },
  viewOriginalText: {
    color: theme.colors.primaryText,
  },
}));
