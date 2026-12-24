import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Text } from '#components/atoms/Text';

/** The recipe's description under "About"; none, nothing. */
export const RecipeAbout: React.FC<{ summary?: string }> = ({ summary }) => {
  const { t } = useTranslation('recipes');
  if (!summary) return null;
  return (
    <View>
      <SectionHeader style={styles.sectionTitleSpacing}>
        {t('recipes.about')}
      </SectionHeader>
      <Text role="body" tone="secondary">
        {summary}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  sectionTitleSpacing: {
    marginBottom: theme.spacing.sm,
  },
}));
