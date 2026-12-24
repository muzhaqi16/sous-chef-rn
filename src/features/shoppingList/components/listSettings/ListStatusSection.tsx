import React from 'react';
import { SettingPressRow } from '#components/molecules/SettingPressRow';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { useTranslation } from '#i18n';
import { InfoRow } from '#components/atoms/InfoRow';
import { listSettingsStyles as styles } from './styles';

interface ListStatusSectionProps {
  completedAt: string | null;
  completing: boolean;
  formatDate: (date?: string | null) => string;
  handleArchiveToggle: () => void;
  handleToggleComplete: () => void;
  isArchived: boolean;
  isCompleted: boolean;
  /** The API lets the viewer edit the list. */
  canEdit: boolean;
  listId: string | undefined;
  reactivating: boolean;
  statusDisplay: string;
}

/** the complete / reactivate / archive row. Owner-only, and only for a list that already exists. */
export const ListStatusSection: React.FC<ListStatusSectionProps> = ({
  completedAt,
  completing,
  formatDate,
  handleArchiveToggle,
  handleToggleComplete,
  isArchived,
  isCompleted,
  canEdit,
  listId,
  reactivating,
  statusDisplay,
}) => {
  const { t } = useTranslation('shoppingList');
  if (!listId || !canEdit) return null;

  return (
    <SettingsSection title={t('shoppingListScreens.listStatusSection')}>
      <InfoRow
        label={t('labels.status')}
        value={statusDisplay}
        containerStyle={styles.infoRow}
      />
      {!!isCompleted && !!completedAt && (
        <InfoRow
          label={t('shoppingListScreens.completedOn')}
          value={formatDate(completedAt)}
          containerStyle={styles.infoRow}
        />
      )}

      {!isArchived && (
        <SettingPressRow
          icon={isCompleted ? 'refresh-outline' : 'checkmark-done-outline'}
          title={
            isCompleted
              ? t('shoppingListScreens.reactivateList')
              : t('shoppingListScreens.markComplete')
          }
          onPress={handleToggleComplete}
          disabled={completing || reactivating}
        />
      )}

      <SettingPressRow
        icon={isArchived ? 'arrow-undo-outline' : 'archive-outline'}
        title={
          isArchived
            ? t('shoppingListScreens.restoreList')
            : t('labels.archiveList')
        }
        onPress={handleArchiveToggle}
      />
    </SettingsSection>
  );
};
