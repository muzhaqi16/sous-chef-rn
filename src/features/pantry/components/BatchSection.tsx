import React from 'react';
import { useTranslation } from '#i18n';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { activeInUseOrder } from '#entities/pantryItem/domain/packages';
import { BatchListItem } from './BatchListItem';
import { useOpenPantryItemBatch } from '#entities/pantryItem/pantryItemData';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { DetailSection } from '#components/molecules/DetailSection';
import { SectionHeaderRow } from '#components/molecules/SectionHeaderRow';

/** Parts in use shown on the page; every part is on its own screen. */
const SHOWN = 3;

interface BatchSectionProps {
  /**
   * Every part the device holds of the stack, used-up ones included.
   * `BatchListItem` reads its own row, so a change re-renders that row alone.
   */
  batches: ReadonlyArray<PantryItemBatch>;
  /** How many parts the stack has had, used-up ones included. */
  totalCount?: number;
  onSeeAll: () => void;
  onUse?: (batchId: string) => void;
  /** Opens the waste sheet on a part; absent for someone who cannot remove. */
  onWaste?: (batchId: string) => void;
  onCorrectSize?: (batchId: string) => void;
}

/** What an item's stock is made of, in the order it is used, and the way to all of it. */
export const BatchSection: React.FC<BatchSectionProps> = ({
  batches,
  totalCount,
  onSeeAll,
  onUse,
  onWaste,
  onCorrectSize,
}) => {
  const { t } = useTranslation('pantry');
  const { openBatch } = useOpenPantryItemBatch();
  const permissions = usePantryPermissions();

  const shown = activeInUseOrder(batches).slice(0, SHOWN);
  const handleOpen = (batchId: string) => {
    void openBatch(batchId);
  };

  return (
    <DetailSection>
      <SectionHeaderRow
        title={t('pantryItemDetail.whatYouHave')}
        action={
          (totalCount ?? batches.length) > shown.length
            ? { label: t('labels.seeAll'), onPress: onSeeAll }
            : undefined
        }
      />
      {shown.map(batch => (
        <BatchListItem
          key={batch.id}
          batch={batch}
          onUse={onUse}
          onOpen={permissions.canEditItems ? handleOpen : undefined}
          onWaste={permissions.canEditItems ? onWaste : undefined}
          onCorrectSize={onCorrectSize}
        />
      ))}
    </DetailSection>
  );
};
