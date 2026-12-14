import { UnitType } from '#graphql/generated/schemaTypes';
import type { PackageContentsValues } from '#domain/stockAmount';
import { statedContents } from '../packageContents';

const nothingStated: PackageContentsValues = {
  unitType: UnitType.Count,
  sizeInput: '',
  sizeUnitDisplay: '',
  sizeUnitId: null,
  sizeUnitType: null,
};

const fiveLb: PackageContentsValues = {
  ...nothingStated,
  sizeInput: '5',
  sizeUnitDisplay: 'lb',
  sizeUnitId: 'unit-lb',
  sizeUnitType: UnitType.Weight,
};

describe('statedContents', () => {
  it('reads what a package holds', () => {
    expect(statedContents(fiveLb)).toEqual({
      amount: 5,
      unitId: 'unit-lb',
      unitType: UnitType.Weight,
    });
  });

  it('reads a count the same way', () => {
    expect(
      statedContents({
        ...nothingStated,
        sizeInput: '10',
        sizeUnitId: 'unit-can',
        sizeUnitType: UnitType.Count,
      }),
    ).toEqual({ amount: 10, unitId: 'unit-can', unitType: UnitType.Count });
  });

  it('reads nothing when no size is stated', () => {
    expect(statedContents(nothingStated)).toBeNull();
  });

  it('reads nothing for a measure, which offers no contents', () => {
    expect(statedContents({ ...fiveLb, unitType: UnitType.Weight })).toBeNull();
  });
});
