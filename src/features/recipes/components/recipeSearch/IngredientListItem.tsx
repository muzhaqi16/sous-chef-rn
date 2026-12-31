import React from 'react';
import { View } from 'react-native';

import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';

import { useIngredientSelection } from '#features/recipes/context/IngredientSelectionContext';
import { StatusLine } from '#components/atoms/StatusLine';
import { Text } from '#components/atoms/Text';
import { expiryStatus } from '#domain/expiry';
import type { IngredientChoice } from '#features/recipes/domain/ingredientChoices';
import { useTranslation } from '#i18n';

// ── Ingredient list item components (FlashList compatible) ──

const IngredientItem: React.FC<{
  choice: IngredientChoice;
  selected: boolean;
  onToggle: (name: string) => void;
}> = ({ choice: { name, expiry }, selected, onToggle }) => {
  const { t } = useTranslation('recipes');
  const status = expiryStatus(expiry, t);
  const handlePress = () => onToggle(name);
  return (
    <AppPressable
      style={styles.ingredientItem}
      onPress={handlePress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
    >
      <Icon
        name={selected ? 'checkbox' : 'square-outline'}
        size="md"
        tone={selected ? 'primary' : 'textSecondary'}
      />
      <View style={styles.ingredientText}>
        <Text role="body">{name}</Text>
        {status ? (
          <StatusLine tone={status.tone}>{status.text}</StatusLine>
        ) : null}
      </View>
    </AppPressable>
  );
};

export const ingredientKeyExtractor = (item: IngredientChoice) => item.id;

const IngredientRenderItem = ({ item }: { item: IngredientChoice }) => {
  const { selectedIngredients, toggleIngredient } = useIngredientSelection();
  return (
    <IngredientItem
      choice={item}
      selected={selectedIngredients.has(item.name)}
      onToggle={toggleIngredient}
    />
  );
};

export const renderIngredientItem = ({ item }: { item: IngredientChoice }) => (
  <IngredientRenderItem item={item} />
);

const styles = StyleSheet.create(theme => ({
  ingredientItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  ingredientText: {
    flex: 1,
    marginLeft: theme.spacing.md,
  },
}));
