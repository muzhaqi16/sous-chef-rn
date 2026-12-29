import React from 'react';
import { useTranslation } from '#i18n';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { activeInUseOrder } from '#entities/pantryItem/domain/packages';
import { BatchListItem } from './BatchListItem';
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
  onOpen?: (batchId: string) => void;
  /** Opens the waste sheet on a part. */
  onWaste?: (batchId: string) => void;
  onCorrectSize?: (batchId: string) => void;
}

/** What an item's stock is made of, in the order it is used, and the way to all of it. */
export const BatchSection: React.FC<BatchSectionProps> = ({
  batches,
  totalCount,
  onSeeAll,
  onUse,
  onOpen,
  onWaste,
  onCorrectSize,
}) => {
  const { t } = useTranslation('pantry');
  const shown = activeInUseOrder(batches).slice(0, SHOWN);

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
          onOpen={onOpen}
          onWaste={onWaste}
          onCorrectSize={onCorrectSize}
        />
      ))}
    </DetailSection>
  );
};
