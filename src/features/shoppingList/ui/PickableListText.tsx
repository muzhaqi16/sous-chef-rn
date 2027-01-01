import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { useTranslation } from '#i18n';

export interface PickableList {
  id: string;
  name: string;
  totalItems?: number | null;
  isDefault?: boolean | null;
  /** Why the person can't add to it; its row is inert. */
  addRefusal?: string;
}

/** A list in a row to pick from: its name over how many items it holds, or that it takes none. */
export const PickableListText: React.FC<{ list: PickableList }> = ({
  list,
}) => {
  const { t } = useTranslation('shoppingList');
  return (
    <View style={styles.text}>
      <Text role="bodyStrong" tone={list.addRefusal ? 'tertiary' : 'primary'}>
        {list.name}
      </Text>
      <Text role="caption" tone="secondary">
        {list.addRefusal
          ? t('shoppingListPicker.cantAddHere')
          : t('labels.itemCount', { count: list.totalItems ?? 0 })}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  text: {
    flex: 1,
    gap: theme.spacing.xs,
  },
}));
