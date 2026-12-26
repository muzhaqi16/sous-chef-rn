import { mixed, object, string, type ObjectSchema } from 'yup';
import { UNIT_TYPES, type UnitType } from '#domain/measure';
import { translateIn } from '#i18n';
import { positiveDecimalRule } from '#utils/validation/common';

const t = translateIn('recipes');

export interface PackageSizeFormValues {
  size: string;
  unit: string;
  unitId: string | null;
  unitType: UnitType | null;
}

export const packageSizeSchema: ObjectSchema<PackageSizeFormValues> = object({
  size: positiveDecimalRule(() => t('cookSheet.sizeInvalid')),
  // A count says how many are inside, not how much.
  unit: string()
    .defined()
    .test(
      'measures',
      () => t('cookSheet.sizeUnit'),
      (_unit, context: { parent: PackageSizeFormValues }) =>
        context.parent.unitType === null ||
        context.parent.unitType === 'WEIGHT' ||
        context.parent.unitType === 'VOLUME',
    ),
  unitId: string().nullable().defined(),
  unitType: mixed<UnitType>().oneOf(UNIT_TYPES).nullable().defined(),
});
