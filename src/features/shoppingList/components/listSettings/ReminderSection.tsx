import React from 'react';
import { View } from 'react-native';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { SettingPressRow } from '#components/molecules/SettingPressRow';
import { SettingsSection } from '#components/organisms/SettingsSection';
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
  const { t } = useTranslation('shoppingList');
  if (!listId || !canEdit) return null;

  return (
    <View style={styles.stack}>
      <SectionHeader variant="overline">
        {t('shoppingListScreens.reminderSection')}
      </SectionHeader>

      <DatePickerField
        label={t('shoppingListScreens.reminderDateLabel')}
        value={reminderDate ? fromDateKey(reminderDate) : null}
        onChange={handleSetReminderDate}
        minimumDate={new Date()}
        placeholder={t('shoppingListScreens.setReminderPlaceholder')}
      />

      {!!isReminderEnabled && (
        <SettingsSection>
          <SettingPressRow
            icon="notifications-off-outline"
            title={t('shoppingListScreens.clearReminder')}
            onPress={handleClearReminder}
          />
        </SettingsSection>
      )}
    </View>
  );
};
