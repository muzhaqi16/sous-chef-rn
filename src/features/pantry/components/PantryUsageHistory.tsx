import React from 'react';
import { DetailSection } from '#components/molecules/DetailSection';
import { SectionHeaderRow } from '#components/molecules/SectionHeaderRow';
import type { ReadingSystem } from '#domain/measure';
import { UsageHistoryRow } from '#features/pantry/components/UsageHistoryRow';
import type { UsageRecord } from '#features/pantry/types';
import { useTranslation } from '#i18n';

/** Lines shown on the item's page; the rest are on the history's own screen. */
const SHOWN = 3;

interface PantryUsageHistoryProps {
  /** The newest lines first. */
  records: readonly UsageRecord[];
  /** Every line the server has, not only the ones read here. */
  totalCount: number;
  readingSystem: ReadingSystem;
  onSeeAll: () => void;
}

/** An item's newest history, and the way to all of it; nothing while it has none. */
export const PantryUsageHistory: React.FC<PantryUsageHistoryProps> = ({
  records,
  totalCount,
  readingSystem,
  onSeeAll,
}) => {
  const { t } = useTranslation('pantry');
  if (records.length === 0) return null;
  return (
    <DetailSection>
      <SectionHeaderRow
        title={t('pantryItemDetail.usageHistory')}
        action={
          totalCount > SHOWN
            ? { label: t('labels.seeAll'), onPress: onSeeAll }
            : undefined
        }
      />
      {records.slice(0, SHOWN).map(record => (
        <UsageHistoryRow
          key={record.id}
          usage={record}
          readingSystem={readingSystem}
        />
      ))}
    </DetailSection>
  );
};
