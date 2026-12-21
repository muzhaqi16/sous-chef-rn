import type { ValidationError } from 'yup';
import type { MeasureReadingShape, UnitType } from '#domain/measure';
import { heldUnit, PIECE } from '#/test-utils/builders/measuringUnits';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import {
  isMultipack,
  labelPieceOf,
  packageUnitOf,
  scanAmountDefaults,
  scanAmountOf,
  scanAmountSchema,
  type ScanAmountFormValues,
} from '../scanAmountFormConfig';

const COUNT: UnitType = 'COUNT';
const VOLUME: UnitType = 'VOLUME';
const piece = { id: 'unit-pc', symbol: 'pc', type: COUNT };
const jar = { id: 'unit-jar', symbol: 'jar', type: COUNT };
const cup = {
  id: 'unit-cup',
  symbol: 'cup',
  type: VOLUME,
};

/** The units the device holds. */
const UNITS = new Map([
  ['unit-pc', heldUnit(PIECE, { id: 'unit-pc', symbol: 'pc' })],
]);

/** A unit as a scan names a container: its symbol in each plural form. */
const container = (id: string, symbol: string) => ({
  id,
  symbol,
});

const reading = (
  value: number,
  unitId: string,
  symbol: string,
  type: UnitType = 'WEIGHT',
): MeasureReadingShape & { unitId: string } => ({
  value,
  unitId,
  symbol,
  isDisplayedAsFraction: false,
  type,
});

const honey: ScannedItem = {
  id: 'item-honey',
  conceptIds: [],
  name: 'Raw Unfiltered Honey',
  upc: '096619222698',
  canEdit: false,
  canSuggest: true,
  netWeight: 1360.78,
  netWeightKind: 'PACKAGE',
  displayUnit: { id: 'unit-g', name: 'gram', symbol: 'g' },
  packageSize: {
    value: 1360.78,
    unitId: 'unit-g',
    metric: reading(1.36, 'unit-kg', 'kg'),
    imperial: reading(3, 'unit-lb', 'lb'),
  },
};

describe('the package a scan is counted in', () => {
  it('joins the counted stack the pantry already holds', () => {
    expect(
      packageUnitOf(honey, { id: 'unit-jar', type: 'COUNT' }, [piece, jar]),
    ).toEqual(jar);
  });

  it('takes a counted tracking unit next', () => {
    expect(
      packageUnitOf({ ...honey, trackingUnit: { ...jar, name: 'jar' } }, null, [
        piece,
      ]),
    ).toMatchObject({ id: 'unit-jar' });
  });

  // A can whose tracking unit is a cup would land as "1 cup".
  it('never counts a package in a measure: a piece instead', () => {
    expect(
      packageUnitOf(
        { ...honey, trackingUnit: { ...cup, name: 'cup' } },
        { id: 'unit-cup', type: 'VOLUME' },
        [piece, cup],
      ),
    ).toEqual(piece);
  });

  it('has none to offer when the device holds no counting unit', () => {
    expect(packageUnitOf(honey, null, [cup])).toBeNull();
  });

  describe('where households agree on a container', () => {
    const learned = {
      ...honey,
      suggestedPackageUnit: container('unit-jar', 'jar'),
    } satisfies ScannedItem;

    // `trackingUnit` reaches the households' container only for a sized pack.
    it('counts in it rather than a piece when the tracking unit is a measure', () => {
      expect(
        packageUnitOf(
          { ...learned, trackingUnit: { ...cup, name: 'cup' } },
          null,
          [piece, cup],
        ),
      ).toEqual(expect.objectContaining(jar));
    });

    it('still joins a counted stack the pantry holds', () => {
      expect(
        packageUnitOf(learned, { id: 'unit-pc', type: 'COUNT' }, [piece]),
      ).toEqual(piece);
    });

    it('comes after a counted tracking unit', () => {
      const bag = {
        id: 'unit-bag',
        name: 'bag',
        symbol: 'bag',
        type: COUNT,
      };
      expect(
        packageUnitOf({ ...learned, trackingUnit: bag }, null, [piece]),
      ).toEqual(bag);
    });
  });
});

describe('the amount a scan prefills', () => {
  it('is one package holding the pack size in the user’s unit system', () => {
    expect(scanAmountDefaults(honey, jar, 'IMPERIAL')).toEqual({
      quantityInput: '1',
      unitDisplay: 'jar',
      unitId: 'unit-jar',
      unitType: 'COUNT',
      sizeInput: '3',
      sizeUnitDisplay: 'lb',
      sizeUnitId: 'unit-lb',
      sizeUnitType: null,
      expiresOn: null,
    });
    expect(scanAmountDefaults(honey, jar, 'METRIC')).toMatchObject({
      sizeInput: '1.36',
      sizeUnitDisplay: 'kg',
      sizeUnitId: 'unit-kg',
    });
  });

  it('leaves the size empty when the record states no package size', () => {
    const unsized = { ...honey, packageSize: undefined };
    expect(
      scanAmountDefaults(
        { ...unsized, netWeightKind: 'SERVING' },
        piece,
        'IMPERIAL',
      ),
    ).toMatchObject({ sizeInput: '', sizeUnitId: null });
  });
});

describe('the amount schema', () => {
  const filled = scanAmountDefaults(honey, jar, 'IMPERIAL');

  const pathOf = async (values: ScanAmountFormValues) => {
    const error = await scanAmountSchema
      .validate(values)
      .catch((e: ValidationError) => e);
    return (error as ValidationError).path;
  };

  it('accepts the prefill', async () => {
    await expect(scanAmountSchema.validate(filled)).resolves.toBeTruthy();
  });

  it.each([
    ['quantityInput', { quantityInput: '0' }],
    ['unitId', { unitId: null }],
    ['sizeInput', { sizeInput: '0' }],
    ['sizeUnitId', { sizeUnitId: null }],
  ])('reports a bad %s on that field', async (path, override) => {
    expect(await pathOf({ ...filled, ...override })).toBe(path);
  });

  it('takes a package with no size', async () => {
    await expect(
      scanAmountSchema.validate({
        ...filled,
        sizeInput: '',
        sizeUnitId: null,
        sizeUnitDisplay: '',
      }),
    ).resolves.toBeTruthy();
  });

  // A measure holds nothing, so any part of one is an amount.
  it('takes a fraction of a measure', async () => {
    await expect(
      scanAmountSchema.validate({
        ...filled,
        quantityInput: '1 1/2',
        unitId: 'unit-cup',
        unitType: 'VOLUME',
      }),
    ).resolves.toBeTruthy();
  });
});

describe('what a scan records', () => {
  const prefilled = scanAmountDefaults(honey, jar, 'IMPERIAL');

  it('leaves the record’s size to the API while the size is as prefilled', () => {
    expect(scanAmountOf(prefilled, prefilled, UNITS)).toEqual({
      packaged: true,
      count: 1,
      unitId: 'unit-jar',
      contents: null,
    });
  });

  it('records a count of what is inside', () => {
    expect(
      scanAmountOf(
        {
          ...prefilled,
          sizeInput: '10',
          sizeUnitId: 'unit-can',
          sizeUnitType: 'COUNT',
        },
        prefilled,
        UNITS,
      ),
    ).toMatchObject({
      contents: { amount: 10, unitId: 'unit-can', unitType: 'COUNT' },
    });
  });

  it('records packs of pieces as the pieces they hold', () => {
    const pieces = {
      unitId: 'unit-pc',
      sizeInput: '4',
      sizeUnitId: 'unit-pc',
      sizeUnitType: COUNT,
    };
    expect(
      scanAmountOf(
        { ...prefilled, ...pieces, quantityInput: '2' },
        prefilled,
        UNITS,
      ),
    ).toEqual({ packaged: false, quantity: 8, unitId: 'unit-pc' });
  });

  it('records a measured amount when the unit is a measure', () => {
    expect(
      scanAmountOf(
        {
          ...prefilled,
          quantityInput: '3',
          unitId: 'unit-lb',
          unitType: 'WEIGHT',
        },
        prefilled,
        UNITS,
      ),
    ).toEqual({ packaged: false, quantity: 3, unitId: 'unit-lb' });
  });

  it('records a part of a count, with nothing stated inside, as an amount', () => {
    expect(
      scanAmountOf(
        { ...prefilled, quantityInput: '1 1/2', sizeInput: '' },
        prefilled,
        UNITS,
      ),
    ).toEqual({ packaged: false, quantity: 1.5, unitId: 'unit-jar' });
  });
});

// A "6 x 250mL" six-pack: the record keeps one package of 1500 mL, and the
// label's pieces come as `packs`.
describe('a multipack', () => {
  const can = { id: 'unit-can', symbol: 'can' };
  const volume = (value: number, id: string, symbol: string) =>
    reading(value, id, symbol, 'VOLUME');
  const sixPack: ScannedItem = {
    id: 'item-sparkling',
    conceptIds: [],
    name: 'Sparkling Water',
    upc: '012000001291',
    canEdit: false,
    canSuggest: true,
    packageSize: {
      value: 1500,
      unitId: 'unit-ml',
      metric: volume(1.5, 'unit-l', 'L'),
      imperial: volume(50.72, 'unit-floz', 'fl oz'),
    },
    packs: {
      count: 6,
      each: {
        value: 250,
        unitId: 'unit-ml',
        metric: volume(250, 'unit-ml', 'ml'),
        imperial: volume(8.45, 'unit-floz', 'fl oz'),
      },
      container: container('unit-can', 'can'),
    },
  };

  it('is counted in the container its label names', () => {
    expect(isMultipack(sixPack)).toBe(true);
    expect(packageUnitOf(sixPack, null, [piece])).toEqual(
      expect.objectContaining({ ...can, type: 'COUNT' }),
    );
  });

  it('still joins a counted stack the pantry holds', () => {
    expect(
      packageUnitOf(sixPack, { id: 'unit-pc', type: 'COUNT' }, [piece]),
    ).toEqual(piece);
  });

  it('takes its label’s container over the one households count it in', () => {
    const learned = {
      ...sixPack,
      suggestedPackageUnit: container('unit-jar', 'jar'),
    } satisfies ScannedItem;
    expect(packageUnitOf(learned, null, [piece])).toMatchObject({
      id: 'unit-can',
    });
  });

  // IN-02: a reading is rounded for display, 250 mL as 1 cup; six of those
  // would be 1420 mL, not the 1500 mL the label states.
  it('sends the label’s piece, never a rounded reading of it', () => {
    const roundedForUs: ScannedItem = {
      ...sixPack,
      packs: {
        ...sixPack.packs!,
        each: {
          ...sixPack.packs!.each,
          imperial: volume(1, 'unit-cup', 'cup'),
        },
      },
    };
    const prefill = scanAmountDefaults(
      roundedForUs,
      packageUnitOf(roundedForUs, null, [piece]),
      'IMPERIAL',
    );
    expect(prefill).toMatchObject({ sizeInput: '1', sizeUnitId: 'unit-cup' });
    expect(
      scanAmountOf(prefill, prefill, UNITS, {
        labelPiece: labelPieceOf(roundedForUs),
      }),
    ).toMatchObject({
      count: 6,
      contents: { amount: 250, unitId: 'unit-ml' },
    });
  });

  it('sends a piece size the user changed, as typed', () => {
    const prefill = scanAmountDefaults(
      sixPack,
      packageUnitOf(sixPack, null, [piece]),
      'METRIC',
    );
    expect(
      scanAmountOf({ ...prefill, sizeInput: '330' }, prefill, UNITS, {
        labelPiece: labelPieceOf(sixPack),
      }),
    ).toMatchObject({ contents: { amount: 330, unitId: 'unit-ml' } });
  });

  it('has no label piece for a single package', () => {
    const single: ScannedItem = {
      ...sixPack,
      packs: { ...sixPack.packs!, count: 1, each: sixPack.packageSize! },
    };
    expect(labelPieceOf(single)).toBeNull();
  });

  it('reads as one package where the label states no pieces', () => {
    const single: ScannedItem = {
      ...sixPack,
      packs: { ...sixPack.packs!, count: 1, each: sixPack.packageSize! },
    };
    expect(isMultipack(single)).toBe(false);
    expect(scanAmountDefaults(single, piece, 'METRIC')).toMatchObject({
      quantityInput: '1',
      sizeInput: '1.5',
      sizeUnitDisplay: 'L',
    });
  });
});
