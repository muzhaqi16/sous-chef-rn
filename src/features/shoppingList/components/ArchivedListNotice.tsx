import React from 'react';
import { AlertBanner } from '#components/molecules/AlertBanner';
import type { ListSummary } from '#entities/shoppingList/domain/shoppingList';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { useTranslation } from '#i18n';

interface ArchivedListNoticeProps {
  list: ListSummary | undefined;
  /** Left out for someone who may not edit the list. */
  onRestore?: () => void;
  restoring: boolean;
}

/** Over a completed or archived list: what it is, and the way back. */
export const ArchivedListNotice: React.FC<ArchivedListNoticeProps> = ({
  list,
  onRestore,
  restoring,
}) => {
  const { t } = useTranslation('shoppingList');
  return (
    <AlertBanner
      title={t(
        list?.status === 'COMPLETED'
          ? 'shoppingListScreen.completedNoticeTitle'
          : 'shoppingListScreen.archivedNoticeTitle',
      )}
      subtitle={t(
        onRestore
          ? 'shoppingListScreen.archivedNoticeBody'
          : 'shoppingListScreen.archivedNoticeReadOnly',
      )}
      icon="archive-outline"
      iconLibrary="Ionicons"
      variant="info"
      action={
        onRestore
          ? {
              label: t('shoppingListScreen.restore'),
              onPress: onRestore,
              disabled: restoring,
              testID: shoppingListTestIDs.restoreList,
            }
          : undefined
      }
      testID={shoppingListTestIDs.archivedNotice}
    />
  );
};
