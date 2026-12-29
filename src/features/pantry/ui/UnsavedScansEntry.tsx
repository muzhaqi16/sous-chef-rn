import React from 'react';
import { Icon } from '#components/atoms/Icon';
import { RowGroup } from '#components/atoms/RowGroup';
import { ItemCard } from '#components/organisms/ItemCard';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTranslation } from '#i18n';
import { useSelectedPantryId } from '#store/useAppStore';

/**
 * The way back to what was scanned for the selected pantry and not saved, an
 * entry like the stock check's. It stays until the list is saved or discarded.
 */
export const UnsavedScansEntry: React.FC<{ packages: number }> = ({
  packages,
}) => {
  const { t } = useTranslation('pantry');
  const { toScanReview } = useAppNavigation();
  const pantryId = useSelectedPantryId();
  return (
    <RowGroup>
      <ItemCard
        id="unsaved-scans"
        title={t('pantryScreen.unsavedScans', { count: packages })}
        subtitle={t('pantryScreen.unsavedScansHint')}
        onPress={() => {
          if (pantryId) toScanReview({ pantryId });
        }}
        rightElement={
          <Icon name="chevron-forward" size="sm" tone="textSecondary" />
        }
        testID={pantryTestIDs.unsavedScansEntry}
      />
    </RowGroup>
  );
};
