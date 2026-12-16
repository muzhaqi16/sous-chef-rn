import React from 'react';
import { View } from 'react-native';
import { Pressable } from '#components/atoms/themedComponents';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { useTranslation } from '#i18n';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { fromDateKey } from '#domain/dateKey';
import { listSettingsStyles as styles } from './styles';

interface ReminderSectionProps {
  handleClearReminder: () => void;
  handleSetReminderDate: (date: Date | null) => void;
  /** The API lets the viewer edit the list. */
  canEdit: boolean;
  listId: string | undefined;
  reminderDate: string | null;
  isReminderEnabled: boolean;
}

/** set or clear a shopping reminder. Owner-only, and only for a list that already exists. */
export const ReminderSection: React.FC<ReminderSectionProps> = ({
  handleClearReminder,
  handleSetReminderDate,
  canEdit,
  listId,
  reminderDate,
  isReminderEnabled,
}) => {
  const { t } = useTranslation();
  if (!listId || !canEdit) return null;

  return (
    <View style={styles.stack}>
      <Text role="bodyStrong">{t('shoppingListScreens.reminderSection')}</Text>

      <DatePickerField
        label={t('shoppingListScreens.reminderDateLabel')}
        value={reminderDate ? fromDateKey(reminderDate) : null}
        onChange={handleSetReminderDate}
        minimumDate={new Date()}
        placeholder={t('shoppingListScreens.setReminderPlaceholder')}
      />

      {!!isReminderEnabled && (
        <Pressable
          style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
          onPress={handleClearReminder}
        >
          <Icon name="notifications-off-outline" size="sm" tone="primary" />
          <Text role="body" tone="accent" style={styles.actionText}>
            {t('shoppingListScreens.clearReminder')}
          </Text>
        </Pressable>
      )}
    </View>
  );
};
