import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { RadioRow } from '#components/molecules/RadioRow';
import type { MoveTarget } from '#features/shoppingList/domain/moveTargets';

interface PantrySelectorProps {
  pantries: readonly MoveTarget[];
  selectedPantryId: string | null;
  onSelect: (pantryId: string) => void;
  /** Rendered under the options — the field the user has to fix is this one. */
  error?: string;
}

/**
 * Required pantry picker for {@link MoveToPantryModal}. Renders nothing when no
 * pantries are available.
 */
export const PantrySelector: React.FC<PantrySelectorProps> = ({
  pantries,
  selectedPantryId,
  onSelect,
  error,
}) => {
  const { t } = useTranslation('shoppingList');

  if (pantries.length === 0) return null;

  return (
    <View>
      <SectionHeader variant="title" style={styles.sectionLabel}>
        {t('labels.selectPantry')}
        <Text role="body" tone="danger">
          {t('moveToPantry.requiredAsterisk')}
        </Text>
      </SectionHeader>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('labels.selectPantry')}
        style={styles.pantryList}
      >
        {pantries.map(pantry => (
          <RadioRow
            key={pantry.id}
            selected={selectedPantryId === pantry.id}
            onPress={() => onSelect(pantry.id)}
            style={[
              styles.pantryOption,
              selectedPantryId === pantry.id && styles.pantryOptionSelected,
            ]}
          >
            <Text role="bodyStrong" style={styles.pantryName}>
              {pantry.name}
            </Text>
            {!!pantry.isDefault && (
              <View style={styles.defaultBadge}>
                <Text role="label" tone="secondary">
                  {t('moveToPantry.defaultLabel')}
                </Text>
              </View>
            )}
          </RadioRow>
        ))}
      </View>
      {!!error && (
        <Text role="error" tone="error" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  error: {
    marginTop: theme.spacing.xs,
  },
  sectionLabel: {
    marginBottom: theme.spacing.sm,
  },
  pantryList: {
    gap: theme.spacing.sm,
  },
  pantryOption: {
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    gap: theme.spacing.sm,
  },
  pantryOptionSelected: {
    borderColor: theme.colors.primary,
  },
  pantryName: {
    flex: 1,
  },
  defaultBadge: {
    paddingVertical: theme.spacing.xs / 2,
    paddingHorizontal: theme.spacing.sm,
    backgroundColor: theme.colors.surfaceVariant,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
  },
}));
