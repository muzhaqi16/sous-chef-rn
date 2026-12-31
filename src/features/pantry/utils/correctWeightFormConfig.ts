import { boolean, mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { UNIT_TYPES, type UnitType } from '#domain/measure';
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

// Exported for the schema test: the parsed weight the caller submits.
export const parseWeight = (values: CorrectWeightFormValues): number =>
  parseDecimalInput(values.weightInput);
