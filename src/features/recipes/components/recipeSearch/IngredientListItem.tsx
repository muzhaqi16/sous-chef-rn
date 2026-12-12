import React from 'react';

import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';

import { useIngredientSelection } from '#features/recipes/context/IngredientSelectionContext';
import { Text } from '#components/atoms/Text';

// ── Ingredient list item components (FlashList compatible) ──

const IngredientItemComponent: React.FC<{
  name: string;
  selected: boolean;
  onToggle: (name: string) => void;
}> = ({ name, selected, onToggle }) => {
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
      <Text role="body" style={styles.ingredientText}>
        {name}
      </Text>
    </AppPressable>
  );
};

const IngredientItem = IngredientItemComponent;

/** Minimal shape the ingredient list cell reads from each pantry item. */
interface IngredientListItemData {
  id: string;
  name: string;
}

export const ingredientKeyExtractor = (item: IngredientListItemData) => item.id;

const IngredientRenderItem = ({ item }: { item: IngredientListItemData }) => {
  const { selectedIngredients, toggleIngredient } = useIngredientSelection();
  return (
    <IngredientItem
      name={item.name}
      selected={selectedIngredients.has(item.name)}
      onToggle={toggleIngredient}
    />
  );
};

export const renderIngredientItem = ({
  item,
}: {
  item: IngredientListItemData;
}) => <IngredientRenderItem item={item} />;

const styles = StyleSheet.create(theme => ({
  ingredientItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  ingredientText: {
    marginLeft: theme.spacing.md,
  },
}));
