import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { AnimatedItemSelector } from '#components/organisms/AnimatedItemSelector/AnimatedItemSelector';
import { ListPickerRow } from '#features/shoppingList/ui/ListPickerRow';
import type { PickableList } from '#features/shoppingList/ui/PickableListText';
import { useTranslation } from '#i18n';

interface UnboughtItemsSheetProps {
  visible: boolean;
  /** How many items the list being completed still has to buy. */
  count: number;
  /** The other lists they may go to. */
  lists: readonly PickableList[];
  onMoveToNew: () => void;
  onMoveTo: (list: PickableList) => void;
  onLeave: () => void;
  onDismiss: () => void;
}

/** Asks where a list's unbought items go as it is completed. */
export const UnboughtItemsSheet: React.FC<UnboughtItemsSheetProps> = ({
  visible,
  count,
  lists,
  onMoveToNew,
  onMoveTo,
  onLeave,
  onDismiss,
}) => {
  const { t } = useTranslation('shoppingList');
  return (
    <AnimatedItemSelector
      isVisible={visible}
      onClose={onDismiss}
      config={{
        title: t('unboughtItems.title', { count }),
        data: lists,
        onSelect: (_id, list) => onMoveTo(list),
        displayProperty: 'name',
        listHeader: (
          <Text role="body" tone="secondary" style={styles.note}>
            {lists.length > 0
              ? t('unboughtItems.pickList', { count })
              : t('unboughtItems.startNew', { count })}
          </Text>
        ),
        // A new list is always there to move them to, so nothing is missing.
        emptyContent: <></>,
        renderCustomItem: (list, _isSelected, onPress) => (
          <ListPickerRow list={list} onPress={onPress} />
        ),
        actions: [
          {
            icon: 'checkmark-done-outline',
            label: t('unboughtItems.leave', { count }),
            onPress: onLeave,
          },
          {
            icon: 'add-outline',
            label: t('unboughtItems.moveToNew'),
            variant: 'primary',
            onPress: onMoveToNew,
          },
        ],
      }}
    />
  );
};

const styles = StyleSheet.create(theme => ({
  note: {
    paddingBottom: theme.spacing.sm,
  },
}));
