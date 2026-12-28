import {
  readingOf,
  type Amount,
  type Measure,
  type ReadingSystem,
} from '#domain/measure';
import {
  estimateAsRead,
  inTwoFigures,
  SMALLEST_PART,
} from '#entities/pantryItem/domain/estimatedUse';
import { useUnitIndex, type UnitIndex } from '#entities/unit/unitData';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useTranslation } from '#i18n';
import {
  formatQuantityDisplay,
  formatQuantityWithUnit,
  formatReading,
  unitLabel,
} from '#utils/formatQuantity';

/** "21 g", "1/16 jar"; null where a part of a package is hardly any. */
const estimateText = (
  { quantity, unitId }: Amount,
  inside: Measure | null,
  { units, system }: { units: UnitIndex; system: ReadingSystem },
): string | null => {
  const reading = inside && readingOf(inside, system);
  const weighed =
    reading &&
    formatReading({ ...reading, value: inTwoFigures(reading.value) });
  if (weighed) return weighed;
  const unit = units.get(unitId);
  if (unit?.type !== 'COUNT') return formatQuantityDisplay(quantity, unit);
  const part = estimateAsRead(quantity);
  if (part === null) return null;
  // Below the cooking fractions, so the formatter would write 0.063.
  return part === SMALLEST_PART
    ? `1/16 ${unitLabel(unit)}`
    : formatQuantityWithUnit(part, unit);
};

/**
 * The words for what an estimate takes of a stack, "about 1/16 jar", or of what
 * is inside its package where that is known. Null where it is hardly any, which
 * each sheet says in its own sentence.
 */
export function useEstimateWords() {
  const { t } = useTranslation('pantry');
  const units = useUnitIndex();
  const system = useReadingSystem();
  return (amount: Amount, inside: Measure | null = null): string | null => {
    const text = estimateText(amount, inside, { units, system });
    return text === null ? null : t('estimate.about', { amount: text });
  };
}
