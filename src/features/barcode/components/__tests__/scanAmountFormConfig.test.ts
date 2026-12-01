import type { ValidationError } from 'yup';
import {
  NetWeightKind,
  UnitSystem,
  UnitType,
} from '#graphql/generated/schemaTypes';
import type { ScannedItem } from '#features/barcode/types';
import {
  isMultipack,
  labelPieceOf,
  packageUnitOf,
  scanAmountDefaults,
  scanAmountOf,
  scanAmountSchema,
  type ScanAmountFormValues,
} from '../scanAmountFormConfig';
import {
  asAbbreviation,
  readingAsAbbreviation,
} from '#/test-utils/fixtures/unitLabels';

const piece = { id: 'unit-pc', symbol: 'pc', type: UnitType.Count };
const jar = { id: 'unit-jar', symbol: 'jar', type: UnitType.Count };
const cup = { id: 'unit-cup', symbol: 'cup', type: UnitType.Volume };
type PackageSize = NonNullable<ScannedItem['packageSize']>;
const reading = (
  value: number,
  id: string,
  symbol: string,
): PackageSize['metric'] =>
  readingAsAbbreviation({
    __typename: 'MeasureReading',
    value,
    unitId: id,
    symbol,
    displayAsFraction: false,
    type: UnitType.Weight,
  });

const honey: ScannedItem = {
  id: 'item-honey',
  conceptIds: [],
  name: 'Raw Unfiltered Honey',
  upc: '096619222698',
  canEdit: false,
  canSuggest: true,
  netWeight: 1360.78,
  netWeightKind: NetWeightKind.Package,
  displayUnit: { id: 'unit-g', name: 'gram', symbol: 'g' },
  packageSize: {
    __typename: 'Measure',
    value: 1360.78,
    unitId: 'unit-g',
    metric: reading(1.36, 'unit-kg', 'kg'),
    imperial: reading(3, 'unit-lb', 'lb'),
  },
};

describe('the package a scan is counted in', () => {
  it('joins the counted stack the pantry already holds', () => {
    expect(
      packageUnitOf(honey, { id: 'unit-jar', type: UnitType.Count }, [
        piece,
        jar,
      ]),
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
        { id: 'unit-cup', type: UnitType.Volume },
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
      suggestedPackageUnit: asAbbreviation({
        __typename: 'Unit',
        id: 'unit-jar',
        symbol: 'jar',
      }),
    } satisfies ScannedItem;

    // `trackingUnit` reaches the households' container only for a sized pack.
    it('counts in it rather than a piece when the tracking unit is a measure', () => {
      expect(
        packageUnitOf(
          { ...learned, trackingUnit: { ...cup, name: 'cup' } },
          null,
          [piece, cup],
        ),
      ).toEqual(expect.objectContaining({ __typename: 'Unit', ...jar }));
    });

    it('still joins a counted stack the pantry holds', () => {
      expect(
        packageUnitOf(learned, { id: 'unit-pc', type: UnitType.Count }, [
          piece,
        ]),
      ).toEqual(piece);
    });

    it('comes after a counted tracking unit', () => {
      const bag = {
        id: 'unit-bag',
        name: 'bag',
        symbol: 'bag',
        type: UnitType.Count,
      };
      expect(
        packageUnitOf({ ...learned, trackingUnit: bag }, null, [piece]),
      ).toEqual(bag);
    });
  });
});

describe('the amount a scan prefills', () => {
  it('is one package holding the pack size in the user’s unit system', () => {
    expect(scanAmountDefaults(honey, jar, UnitSystem.Imperial)).toEqual({
      quantityInput: '1',
      unitDisplay: 'jar',
      unitId: 'unit-jar',
      unitType: UnitType.Count,
      sizeInput: '3',
      sizeUnitDisplay: 'lb',
      sizeUnitId: 'unit-lb',
      sizeUnitType: null,
      expiresOn: null,
    });
    expect(scanAmountDefaults(honey, jar, UnitSystem.Metric)).toMatchObject({
      sizeInput: '1.36',
      sizeUnitDisplay: 'kg',
      sizeUnitId: 'unit-kg',
    });
  });

  it('leaves the size empty when the record states no package size', () => {
    const unsized = { ...honey, packageSize: undefined };
    expect(
      scanAmountDefaults(
        { ...unsized, netWeightKind: NetWeightKind.Serving },
        piece,
        UnitSystem.Imperial,
      ),
    ).toMatchObject({ sizeInput: '', sizeUnitId: null });
  });
});

describe('the amount schema', () => {
  const filled = scanAmountDefaults(honey, jar, UnitSystem.Imperial);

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
    ['quantityInput', { quantityInput: '1 1/2' }],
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
        unitType: UnitType.Volume,
      }),
    ).resolves.toBeTruthy();
  });
});

describe('what a scan records', () => {
  const prefilled = scanAmountDefaults(honey, jar, UnitSystem.Imperial);

  it('leaves the record’s size to the API while the size is as prefilled', () => {
    expect(scanAmountOf(prefilled, prefilled)).toEqual({
      packaged: true,
      count: 1,
      unitId: 'unit-jar',
      contents: null,
    });
  });

  it('sends a size the user changed', () => {
    expect(
      scanAmountOf({ ...prefilled, sizeInput: '2.5' }, prefilled),
    ).toMatchObject({
      contents: { amount: 2.5, unitId: 'unit-lb' },
    });
  });

  it('records a count of what is inside', () => {
    expect(
      scanAmountOf(
        {
          ...prefilled,
          sizeInput: '10',
          sizeUnitId: 'unit-can',
          sizeUnitType: UnitType.Count,
        },
        prefilled,
      ),
    ).toMatchObject({
      contents: { amount: 10, unitId: 'unit-can', unitType: UnitType.Count },
    });
  });

  it('records a measured amount when the unit is a measure', () => {
    expect(
      scanAmountOf(
        {
          ...prefilled,
          quantityInput: '3',
          unitId: 'unit-lb',
          unitType: UnitType.Weight,
        },
        prefilled,
      ),
    ).toEqual({ packaged: false, quantity: 3, unitId: 'unit-lb' });
  });

  it('records a part of a count, with nothing stated inside, as an amount', () => {
    expect(
      scanAmountOf(
        { ...prefilled, quantityInput: '1 1/2', sizeInput: '' },
        prefilled,
      ),
    ).toEqual({ packaged: false, quantity: 1.5, unitId: 'unit-jar' });
  });
});

// A "6 x 250mL" six-pack: the record keeps one package of 1500 mL, and the
// label's pieces come as `packs`.
describe('a multipack', () => {
  const can = { id: 'unit-can', symbol: 'can' };
  const volume = (value: number, id: string, symbol: string) => ({
    ...reading(value, id, symbol),
    type: UnitType.Volume,
  });
  const sixPack: ScannedItem = {
    id: 'item-sparkling',
    conceptIds: [],
    name: 'Sparkling Water',
    upc: '012000001291',
    canEdit: false,
    canSuggest: true,
    packageSize: {
      __typename: 'Measure',
      value: 1500,
      unitId: 'unit-ml',
      metric: volume(1.5, 'unit-l', 'L'),
      imperial: volume(50.72, 'unit-floz', 'fl oz'),
    },
    packs: {
      __typename: 'PackStatement',
      count: 6,
      each: {
        __typename: 'Measure',
        value: 250,
        unitId: 'unit-ml',
        metric: volume(250, 'unit-ml', 'ml'),
        imperial: volume(8.45, 'unit-floz', 'fl oz'),
      },
      container: asAbbreviation({ __typename: 'Unit', ...can }),
    },
  };

  it('is counted in the container its label names', () => {
    expect(isMultipack(sixPack)).toBe(true);
    expect(packageUnitOf(sixPack, null, [piece])).toEqual(
      expect.objectContaining({
        ...can,
        __typename: 'Unit',
        type: UnitType.Count,
      }),
    );
  });

  it('still joins a counted stack the pantry holds', () => {
    expect(
      packageUnitOf(sixPack, { id: 'unit-pc', type: UnitType.Count }, [piece]),
    ).toEqual(piece);
  });

  it('takes its label’s container over the one households count it in', () => {
    const learned = {
      ...sixPack,
      suggestedPackageUnit: asAbbreviation({
        __typename: 'Unit',
        id: 'unit-jar',
        symbol: 'jar',
      }),
    } satisfies ScannedItem;
    expect(packageUnitOf(learned, null, [piece])).toMatchObject({
      id: 'unit-can',
    });
  });

  it('prefills its pieces: 6, each one piece’s size', () => {
    const prefill = scanAmountDefaults(
      sixPack,
      packageUnitOf(sixPack, null, [piece]),
      UnitSystem.Metric,
    );
    expect(prefill).toMatchObject({
      quantityInput: '6',
      unitDisplay: 'can',
      unitId: 'unit-can',
      sizeInput: '250',
      sizeUnitDisplay: 'ml',
      sizeUnitId: 'unit-ml',
    });
  });

  // Without the size, the API would give each can the record's whole 1500 mL.
  it('always sends the piece’s size, as prefilled', () => {
    const prefill = scanAmountDefaults(
      sixPack,
      packageUnitOf(sixPack, null, [piece]),
      UnitSystem.Metric,
    );
    expect(
      scanAmountOf(prefill, prefill, { labelPiece: labelPieceOf(sixPack) }),
    ).toEqual({
      packaged: true,
      count: 6,
      unitId: 'unit-can',
      contents: { amount: 250, unitId: 'unit-ml', unitType: UnitType.Volume },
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
      UnitSystem.Imperial,
    );
    expect(prefill).toMatchObject({ sizeInput: '1', sizeUnitId: 'unit-cup' });
    expect(
      scanAmountOf(prefill, prefill, {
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
      UnitSystem.Metric,
    );
    expect(
      scanAmountOf({ ...prefill, sizeInput: '330' }, prefill, {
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
    expect(scanAmountDefaults(single, piece, UnitSystem.Metric)).toMatchObject({
      quantityInput: '1',
      sizeInput: '1.5',
      sizeUnitDisplay: 'L',
    });
  });
});
