import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { Chip } from '#components/molecules/Chip';
import { useTranslation } from '#i18n';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

export interface RestrictionSectionItem {
  id: string;
  label: string;
}

export interface RestrictionSectionProps {
  title: string;
  /** What the list does, shown whether it holds anything or not. */
  note?: string;
  existingItems: RestrictionSectionItem[];
  /** Gets the row as shown, so a confirmation can name it. */
  onRemove: (item: RestrictionSectionItem) => void;
  onAddPress: () => void;
  /** Why nothing can be added: shown, and read with the add button's name. */
  addDisabledReason?: string;
  /** Why the list may lack some of its items: shown with those it has, or in place of none. */
  unread?: string;
  emptyMessage?: string;
}

export const RestrictionSection: React.FC<RestrictionSectionProps> = ({
  title,
  note,
  existingItems,
  onRemove,
  onAddPress,
  addDisabledReason,
  unread,
  emptyMessage,
}) => {
  const { t } = useTranslation('profile');
  return (
    <View>
      {/* Header with title and add button */}
      <View style={styles.header}>
        <Text role="bodyStrong" tone="secondary" style={styles.title}>
          {title}
        </Text>
        <IconButton
          name="add"
          size="xsPlus"
          tone="primary"
          onPress={onAddPress}
          disabled={addDisabledReason !== undefined}
          accessibilityLabel={accessibilityLabelOf(
            t('labels.addNamed', { name: title }),
            addDisabledReason,
          )}
          filled={{ size: 'sm', tone: 'primaryLight' }}
          pulled
        />
      </View>
      {[note, addDisabledReason, unread].map(line =>
        line ? (
          <Text key={line} role="caption" tone="secondary" style={styles.note}>
            {line}
          </Text>
        ) : null,
      )}
      {/* Chip grid showing existing items */}
      {existingItems.length > 0 ? (
        <View style={styles.chipContainer}>
          {existingItems.map(item => (
            <Chip
              key={item.id}
              label={item.label}
              removable
              onPress={() => onRemove(item)}
              accessibilityLabel={t('a11y.removeNamed', { name: item.label })}
            />
          ))}
        </View>
      ) : unread ? null : (
        <Text role="caption" tone="secondary">
          {emptyMessage ?? t('restrictionSection.empty')}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  title: {
    flexShrink: 1,
  },
  note: {
    marginBottom: theme.spacing.sm,
  },
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.xs,
  },
}));
