import React from 'react';
import { useTranslation, type TranslationKey } from '#i18n';
import {
  ChipScrollRow,
  type ChipOption,
} from '#components/molecules/ChipScrollRow';
import { fromDateKey, type DaySpan } from '#domain/dateKey';
import type {
  AnalyticsRange,
  DateRange,
} from '#features/pantry/domain/analytics';
import { formatDateRange } from '#utils/formatters/date';

interface DateRangeOption {
  value: DateRange;
  /** i18n key path — the options array is module-level, so no hook. */
  labelKey: TranslationKey<'pantry'>;
}

const DATE_RANGE_OPTIONS: DateRangeOption[] = [
  { value: 'LAST_WEEK', labelKey: 'dateRange.week' },
  { value: 'LAST_MONTH', labelKey: 'dateRange.month' },
  { value: 'LAST_QUARTER', labelKey: 'dateRange.quarter' },
  { value: 'LAST_YEAR', labelKey: 'dateRange.year' },
];

/** What a chip picks: a range back from today, or the days stated. */
type RangeChip = DateRange | 'DAYS';

interface DateRangeFilterProps {
  selected: AnalyticsRange;
  /** Stated days to offer before the ranges, such as a weekly digest's. */
  days?: DaySpan;
  onSelect: (range: AnalyticsRange) => void;
}

export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({
  selected,
  days,
  onSelect,
}) => {
  const { t } = useTranslation('pantry');
  const picked: RangeChip = typeof selected === 'string' ? selected : 'DAYS';
  const options: ChipOption<RangeChip>[] = DATE_RANGE_OPTIONS.map(option => ({
    key: option.value,
    label: t(option.labelKey),
  }));
  if (days) {
    options.unshift({
      key: 'DAYS',
      label: formatDateRange(
        fromDateKey(days.startsOn),
        fromDateKey(days.endsOn),
      ),
    });
  }
  return (
    <ChipScrollRow
      options={options}
      selected={picked}
      onSelect={key => {
        if (key !== 'DAYS') onSelect(key);
        else if (days) onSelect(days);
      }}
    />
  );
};
