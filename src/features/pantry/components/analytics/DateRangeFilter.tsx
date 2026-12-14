import React from 'react';
import { useTranslation, type TranslationKey } from '#i18n';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import type { DateRange } from '#features/pantry/domain/analytics';

interface DateRangeOption {
  value: DateRange;
  /** i18n key path — the options array is module-level, so no hook. */
  labelKey: TranslationKey;
}

const DATE_RANGE_OPTIONS: DateRangeOption[] = [
  { value: 'LAST_WEEK', labelKey: 'dateRange.week' },
  { value: 'LAST_MONTH', labelKey: 'dateRange.month' },
  { value: 'LAST_QUARTER', labelKey: 'dateRange.quarter' },
  { value: 'LAST_YEAR', labelKey: 'dateRange.year' },
];

interface DateRangeFilterProps {
  selected: DateRange;
  onSelect: (range: DateRange) => void;
}

export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({
  selected,
  onSelect,
}) => {
  const { t } = useTranslation();
  return (
    <ChipScrollRow
      options={DATE_RANGE_OPTIONS.map(option => ({
        key: option.value,
        label: t(option.labelKey),
      }))}
      selected={selected}
      onSelect={onSelect}
    />
  );
};
