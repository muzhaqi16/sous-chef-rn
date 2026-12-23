import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { StatusLine } from '#components/atoms/StatusLine';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { useTranslation } from '#i18n';

interface SavedMatchNoteProps {
  pantryName: string;
  servings: number | null;
  onChangeServings: () => void;
  /** The server is out of reach, so nothing is checked. */
  offline: boolean;
  reading: boolean;
  failed: boolean;
  onRetry: () => void;
  unsureCount: number;
  /** Back to every saved recipe, where no list below offers it. */
  onShowAll?: () => void;
}

/**
 * What the saved recipes below were checked against, and whether every one
 * has been: a result still coming in never reads as the whole answer.
 */
export const SavedMatchNote: React.FC<SavedMatchNoteProps> = ({
  pantryName,
  servings,
  onChangeServings,
  offline,
  reading,
  failed,
  onRetry,
  unsureCount,
  onShowAll,
}) => {
  const { t } = useTranslation('recipes');
  const context = () => {
    if (offline) {
      return t('recipes.matchingNeedsConnection', { pantry: pantryName });
    }
    return servings === null
      ? t('recipes.matchedAtOwnServings', { pantry: pantryName })
      : t('recipes.matchedForPeople', { pantry: pantryName, count: servings });
  };
  return (
    <View style={styles.note}>
      <Text role="footnote" tone="secondary">
        {context()}
      </Text>
      <View style={styles.actions}>
        {offline ? null : (
          <TextLink
            label={t('recipes.changeServings')}
            onPress={onChangeServings}
            testID={recipesTestIDs.savedMatchServings}
          />
        )}
        {onShowAll ? (
          <TextLink
            label={t('recipes.showAllSaved')}
            onPress={onShowAll}
            testID={recipesTestIDs.savedMatchShowAll}
          />
        ) : null}
      </View>
      {reading ? (
        <StatusLine tone="pending">{t('recipes.matchingSaved')}</StatusLine>
      ) : null}
      {failed ? (
        <View style={styles.actions}>
          <StatusLine tone="warning">
            {t('recipes.matchingIncomplete')}
          </StatusLine>
          <TextLink
            label={t('labels.tryAgain')}
            onPress={onRetry}
            testID={recipesTestIDs.savedMatchRetry}
          />
        </View>
      ) : null}
      {unsureCount > 0 ? (
        <Text role="footnote" tone="secondary">
          {t('recipes.moreToCheck', {
            count: unsureCount,
            all: t('labels.all'),
          })}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  note: {
    gap: theme.spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: theme.spacing.md,
  },
}));
