import { boolean, mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { UNIT_TYPES, type UnitType } from '#domain/measure';
import type {
  PantryItem,
  PantryItemBatch,
} from '#entities/pantryItem/domain/pantryItem';
import { unitLabel } from '#utils/formatQuantity';
import { formatNumberForInput } from '#utils/formatters/number';
import { positiveDecimalRule } from '#utils/validation/common';
import { parseDecimalInput } from '#utils/parseDecimalInput';

const t = translateIn('pantry');

export interface CorrectWeightFormValues {
  weightInput: string;
  unitDisplay: string;
  selectedUnitId: string | null;
  selectedUnitType: UnitType | null;
  /** A first count of what a package holds: it restates no stock. */
  definesCount: boolean;
  reason: string;
}

export const correctWeightSchema: ObjectSchema<CorrectWeightFormValues> =
  object({
    weightInput: positiveDecimalRule(() => t('correctWeight.invalidWeight')),
    unitDisplay: string().defined(),
    selectedUnitId: string().nullable().defined(),
    selectedUnitType: mixed<UnitType>().oneOf(UNIT_TYPES).nullable().defined(),
    definesCount: boolean().defined(),
    // A correction records why; a first count changes nothing held.
    reason: string()
      .trim()
      .defined()
      .test(
        'reason-given',
        () => t('correctWeight.reasonRequired'),
        (value, context: { parent: CorrectWeightFormValues }) =>
          context.parent.definesCount || !!value,
      ),
  });

export const correctWeightDefaults = (): CorrectWeightFormValues => ({
  weightInput: '',
  unitDisplay: '',
  selectedUnitId: null,
  selectedUnitType: null,
  definesCount: false,
  reason: '',
});

/**
 * What one package of the batch holds, and the unit its weight is in: its own,
 * or its stack's. One with no weight is as big as the pieces in it.
 */
export function packageHolds(
  stack: Pick<
    PantryItem,
    'netWeightUnit' | 'portionsPerTrackingUnit' | 'portionUnit'
  >,
  batch: Pick<
    PantryItemBatch,
    'netWeight' | 'netWeightUnit' | 'portionsPerTrackingUnit'
  >,
) {
  const weightUnit = batch.netWeightUnit ?? stack.netWeightUnit;
  const pieces =
    batch.netWeight === null
      ? batch.portionsPerTrackingUnit ?? stack.portionsPerTrackingUnit
      : null;
  const pieceUnit = pieces === null ? null : stack.portionUnit;
  return pieceUnit
    ? { amount: pieces, unit: pieceUnit, countType: pieceUnit.type, weightUnit }
    : {
        amount: batch.netWeight,
        unit: weightUnit,
        countType: null,
        weightUnit,
      };
}

/**
 * The form as it opens on a batch: its size as stored, never as a reading
 * rounds it, so a correction that leaves it untouched leaves it as it was.
 */
export function correctWeightValues(
  ...held: Parameters<typeof packageHolds>
): CorrectWeightFormValues {
  const { amount, unit, countType } = packageHolds(...held);
  return {
    ...correctWeightDefaults(),
    weightInput: formatNumberForInput(amount),
    unitDisplay: unitLabel(unit),
    selectedUnitId: unit?.id ?? null,
    selectedUnitType: countType,
  };
}

// Exported for the schema test: the parsed weight the caller submits.
export const parseWeight = (values: CorrectWeightFormValues): number =>
  parseDecimalInput(values.weightInput);
