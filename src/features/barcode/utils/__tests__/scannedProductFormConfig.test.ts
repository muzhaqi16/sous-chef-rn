import type { ValidationError } from 'yup';
import {
  scannedProductSchema,
  type ScannedProductFormValues,
} from '#features/barcode/utils/scannedProductFormConfig';

const oneJar: ScannedProductFormValues = {
  name: '',
  quantityInput: '1',
  unitDisplay: 'jar',
  unitId: 'unit-jar',
  unitType: 'COUNT',
  sizeInput: '3',
  sizeUnitDisplay: 'lb',
  sizeUnitId: 'unit-lb',
  sizeUnitType: null,
  expiresOn: null,
  storageState: null,
};

const validate = (
  override: Partial<ScannedProductFormValues>,
  asksName = false,
) =>
  scannedProductSchema.validate(
    { ...oneJar, ...override },
    { context: { asksName } },
  );

const pathOf = async (
  override: Partial<ScannedProductFormValues>,
  asksName?: boolean,
) => {
  const error = await validate(override, asksName).catch(
    (e: ValidationError) => e,
  );
  return (error as ValidationError).path;
};

describe('what a scanned product may record', () => {
  it.each([
    ['one sized package', {}],
    [
      'a package with no size',
      { sizeInput: '', sizeUnitId: null, sizeUnitDisplay: '' },
    ],
    // A measure holds nothing, so any part of one is an amount.
    [
      'a fraction of a measure',
      {
        quantityInput: '1 1/2',
        unitId: 'unit-cup',
        unitType: 'VOLUME' as const,
      },
    ],
  ])('takes %s', async (_what, override) => {
    await expect(validate(override)).resolves.toBeTruthy();
  });

  it.each([
    ['quantityInput', { quantityInput: '0' }],
    ['unitId', { unitId: null }],
    ['sizeInput', { sizeInput: '0' }],
    ['sizeUnitId', { sizeUnitId: null }],
  ])('reports a bad %s on that field', async (path, override) => {
    expect(await pathOf(override)).toBe(path);
  });

  it('asks for a name only where nobody knows the product', async () => {
    expect(await pathOf({ name: ' ' }, true)).toBe('name');
    await expect(validate({ name: 'Plum jam' }, true)).resolves.toBeTruthy();
    await expect(validate({ name: '' })).resolves.toBeTruthy();
  });
});
