import { isOwnKey } from '#domain/isOwnKey';
import type { UsageSource } from '#entities/pantryItem/domain/usage';
import type { PeriodGranularity } from '#features/pantry/domain/analytics';
import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import { safeParseDate } from '#utils/dateUtils';
import { unitLabel, type UnitLabelSource } from '#utils/formatQuantity';
import { formatMonthDay, formatMonthYear } from '#utils/formatters/date';

const SOURCE_LABEL_KEYS: Record<UsageSource, TranslationKey<'pantry'>> = {
  MANUAL: 'pantryAnalytics.sourceManual',
  RECIPE_AUTO: 'pantryAnalytics.sourceRecipeAuto',
  RECIPE_MANUAL: 'pantryAnalytics.sourceRecipeManual',
  TRANSFER: 'usagePurpose.TRANSFER',
  WASTE: 'usagePurpose.WASTE',
};

/**
 * Where a use was recorded from. The server can send a member newer than this
 * build, which reads as unknown, never as the raw member.
 */
export const usageSourceLabel = (
  source: UsageSource,
  t: Translate<'pantry'>,
): string =>
  isOwnKey(SOURCE_LABEL_KEYS, source)
    ? t(SOURCE_LABEL_KEYS[source])
    : t('labels.unknown');

/**
 * `label` is the period's first day or month on the household's calendar
 * (`2026-09-14`, `2026-09`), read as a date and written in the app's language.
 */
export const periodText = (
  label: string,
  granularity: PeriodGranularity,
): string => {
  const date = safeParseDate(label);
  if (!date) return '';
  return granularity === 'MONTHLY'
    ? formatMonthYear(date)
    : formatMonthDay(date);
};

/** What a cost is per ("lata"): its unit, else the symbol it was tallied by. */
export const costUnitLabel = (cost: {
  unit: UnitLabelSource | null;
  unitSymbol: string | null;
}): string => unitLabel(cost.unit ?? { symbol: cost.unitSymbol });
