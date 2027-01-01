import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { Chip } from '#components/molecules/Chip';
import type { ReligiousDiet } from '#entities/account/domain/account';
import { RELIGIOUS_DIET_OPTIONS } from '#domain/dietary';

interface ReligiousDietPickerProps {
  value: ReligiousDiet | null;
  onChange: (next: ReligiousDiet | null) => void;
}

/**
 * Halal or Kosher, at most one, a tap on the chosen one clearing it. Private:
 * it screens the user's own suggestions and is never shown to their homes.
 */
export const ReligiousDietPicker = ({
  value,
  onChange,
}: ReligiousDietPickerProps) => {
  const { t } = useTranslation('profile');
  return (
    <View style={styles.section}>
      <Text role="bodyStrong">{t('dietaryProfile.religiousDietTitle')}</Text>
      <View style={styles.chips}>
        {RELIGIOUS_DIET_OPTIONS.map(option => (
          <Chip
            key={option.value}
            label={t(option.labelKey)}
            selected={value === option.value}
            onPress={() =>
              onChange(value === option.value ? null : option.value)
            }
          />
        ))}
      </View>
      {RELIGIOUS_DIET_OPTIONS.map(option => (
        <Text key={option.value} role="caption" tone="secondary">
          {t(`dietaryProfile.religiousDietCovers.${option.value}`)}
        </Text>
      ))}
      <Text role="caption" tone="secondary">
        {t('dietaryProfile.religiousDietPrivate')}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  section: {
    gap: theme.spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
}));
