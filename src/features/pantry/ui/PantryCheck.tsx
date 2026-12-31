import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Card } from '#components/atoms/Card';
import { IconButton } from '#components/atoms/IconButton';
import { Reveal } from '#components/atoms/Reveal';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { PANTRY_ACCURACIES } from '#domain/pantryCheck';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useTranslation } from '#i18n';
import { usePantryCheck } from '#features/pantry/hooks/usePantryCheck';

/**
 * How close the pantry is to the kitchen, in one tap. It brings the space
 * under it, so it sits where its parent sets no gap (`Reveal`).
 */
export const PantryCheck: React.FC<{ isFocused: boolean }> = ({
  isFocused,
}) => {
  const { t } = useTranslation('pantry');
  const { open, answered, answer, dismiss } = usePantryCheck({ isFocused });
  return (
    <Reveal open={open}>
      <View style={styles.block}>
        <Card radius="xl" testID={pantryTestIDs.pantryCheck}>
          {answered ? (
            <Text role="body">{t('pantryCheck.thanks')}</Text>
          ) : (
            <>
              <View style={styles.header}>
                <Text
                  role="heading"
                  accessibilityRole="header"
                  style={styles.title}
                >
                  {t('pantryCheck.title')}
                </Text>
                <IconButton
                  name="close"
                  size="sm"
                  tone="textSecondary"
                  pulled
                  onPress={dismiss}
                  accessibilityLabel={t('labels.notNow')}
                  testID={pantryTestIDs.pantryCheckNotNow}
                />
              </View>
              <View style={styles.answers}>
                {PANTRY_ACCURACIES.map(accuracy => (
                  <Button
                    key={accuracy}
                    title={t(`pantryCheck.${accuracy}`)}
                    variant="secondary"
                    size="small"
                    onPress={() => answer(accuracy)}
                    style={styles.answer}
                    testID={pantryTestIDs.pantryCheckAnswer(accuracy)}
                  />
                ))}
              </View>
            </>
          )}
        </Card>
      </View>
    </Reveal>
  );
};

const styles = StyleSheet.create(theme => ({
  block: {
    paddingBottom: theme.layout.sectionGap,
  },
  header: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  title: {
    flex: 1,
  },
  answers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  answer: {
    flexGrow: 1,
  },
}));
