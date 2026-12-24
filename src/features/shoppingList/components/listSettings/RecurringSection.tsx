import React from 'react';
import { SettingPressRow } from '#components/molecules/SettingPressRow';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { useTranslation } from '#i18n';
import { InfoRow } from '#components/atoms/InfoRow';
import type { RepeatPattern } from '#entities/shoppingList/domain/shoppingList';
import { listSettingsStyles as styles } from './styles';

interface RecurringSectionProps {
  formatDate: (date?: string | null) => string;
  generating: boolean;
  handleGenerateNext: () => void;
  handleStopRecurring: () => void;
  /** The API lets the viewer edit the list. */
  canEdit: boolean;
  isRecurring: boolean;
  listId: string | undefined;
  nextRecurringDate: string | null;
  patternLabel: (pattern: RepeatPattern | null) => string;
  recurringPattern: RepeatPattern | null;
  setShowPatternPicker: (show: boolean) => void;
}

/** set up or stop auto-regeneration. Owner-only, and only for a list that already exists. */
export const RecurringSection: React.FC<RecurringSectionProps> = ({
  formatDate,
  generating,
  handleGenerateNext,
  handleStopRecurring,
  canEdit,
  isRecurring,
  listId,
  nextRecurringDate,
  patternLabel,
  recurringPattern,
  setShowPatternPicker,
}) => {
  const { t } = useTranslation('shoppingList');
  if (!listId || !canEdit) return null;

  return (
    <SettingsSection title={t('shoppingListScreens.recurringSection')}>
      {isRecurring ? (
        <>
          <InfoRow
            label={t('shoppingListScreens.recurringPatternLabel')}
            value={patternLabel(recurringPattern)}
            containerStyle={styles.infoRow}
          />
          {!!nextRecurringDate && (
            <InfoRow
              label={t('shoppingListScreens.nextOccurrence')}
              value={formatDate(nextRecurringDate)}
              containerStyle={styles.infoRow}
            />
          )}
          <SettingPressRow
            icon="add-circle-outline"
            title={t('shoppingListScreens.generateNextList')}
            onPress={handleGenerateNext}
            disabled={generating}
          />
          <SettingPressRow
            icon="close-circle-outline"
            title={t('shoppingListScreens.stopRecurring')}
            onPress={handleStopRecurring}
          />
        </>
      ) : (
        <SettingPressRow
          icon="repeat-outline"
          title={t('shoppingListScreens.makeRecurring')}
          trailingIcon="chevron-forward"
          onPress={() => setShowPatternPicker(true)}
        />
      )}
    </SettingsSection>
  );
};
