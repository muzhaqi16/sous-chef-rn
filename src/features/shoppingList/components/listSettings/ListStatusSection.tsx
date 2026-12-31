import React from 'react';
import { SettingPressRow } from '#components/molecules/SettingPressRow';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { useTranslation } from '#i18n';
import { InfoRow } from '#components/atoms/InfoRow';
import { listSettingsStyles as styles } from './styles';

interface ListStatusSectionProps {
  /** Null for a list that isn't completed. */
  completedAt: string | null;
  formatDate: (date?: string | null) => string;
  handleArchive: () => void;
  handleComplete: () => void;
  handleRestore: () => void;
  /** Completed or archived. */
  inArchive: boolean;
  /** Other people see the list, so it leaves theirs too. */
  isShared: boolean;
  /** The API lets the viewer edit the list. */
  canEdit: boolean;
  listId: string | undefined;
  busy: boolean;
  statusDisplay: string;
}

/** Completes, archives or restores the list, each saying what it does. */
export const ListStatusSection: React.FC<ListStatusSectionProps> = ({
  completedAt,
  formatDate,
  handleArchive,
  handleComplete,
  handleRestore,
  inArchive,
  isShared,
  canEdit,
  listId,
  busy,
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
      {!!completedAt && (
        <InfoRow
          label={t('shoppingListScreens.completedOn')}
          value={formatDate(completedAt)}
          containerStyle={styles.infoRow}
        />
      )}

      {inArchive ? (
        <SettingPressRow
          icon="arrow-undo-outline"
          title={t('shoppingListScreens.restoreList')}
          description={t('shoppingListScreens.restoreListDesc')}
          onPress={handleRestore}
          disabled={busy}
        />
      ) : (
        <>
          <SettingPressRow
            icon="checkmark-done-outline"
            title={t('shoppingListScreens.markComplete')}
            description={
              isShared
                ? t('shoppingListScreens.markCompleteSharedDesc')
                : t('shoppingListScreens.markCompleteDesc')
            }
            onPress={handleComplete}
            disabled={busy}
          />
          <SettingPressRow
            icon="archive-outline"
            title={t('labels.archiveList')}
            description={
              isShared
                ? t('shoppingListScreens.archiveListSharedDesc')
                : t('shoppingListScreens.archiveListDesc')
            }
            onPress={handleArchive}
            disabled={busy}
          />
        </>
      )}
    </SettingsSection>
  );
};
