import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { Pressable } from '#components/atoms/themedComponents';
import { useTranslation } from '#i18n';

export interface PickableList {
  id: string;
  name: string;
  totalItems?: number | null;
  isDefault?: boolean | null;
  /** Why the person can't add to it: shown in its count's place, the row inert. */
  addRefusal?: string;
}

/** A shopping list to pick in a sheet: its name, how many items it holds, the default marked. */
export const ListPickerRow: React.FC<{
  list: PickableList;
  onPress: () => void;
}> = ({ list, onPress }) => {
  const { t } = useTranslation('shoppingList');
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={onPress}
      disabled={!!list.addRefusal}
    >
      <View style={styles.info}>
        <Text
          role="bodyStrong"
          tone={list.addRefusal ? 'tertiary' : 'primary'}
          style={styles.name}
        >
          {list.name}
        </Text>
        <Text role="caption" style={styles.count}>
          {list.addRefusal ??
            t('labels.itemCount', { count: list.totalItems ?? 0 })}
        </Text>
      </View>
      {!!list.isDefault && (
        <View style={styles.defaultBadge}>
          <Text role="label" style={styles.defaultBadgeText}>
            {t('labels.defaultBadge')}
          </Text>
        </View>
      )}
      <Icon
        name="chevron-forward"
        size="sm"
        tone={list.addRefusal ? 'iconDisabled' : 'textSecondary'}
      />
    </Pressable>
  );
};

const styles = StyleSheet.create(theme => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.md,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
    gap: theme.spacing.md,
  },
  info: {
    flex: 1,
  },
  name: {
    marginBottom: theme.spacing.xs,
  },
  count: {
    color: theme.colors.textSecondary,
  },
  defaultBadge: {
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.primaryLight,
  },
  defaultBadgeText: {
    color: theme.colors.onPrimaryLight,
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
}));
