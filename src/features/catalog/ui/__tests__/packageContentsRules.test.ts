import { UnitType } from '#graphql/generated/schemaTypes';
import { isPickedWhenSized, isWholeWhenSized } from '../packageContentsRules';

describe('the rules', () => {
  it('asks a stated size for its unit', () => {
    expect(isPickedWhenSized(null, UnitType.Count, '5')).toBe(false);
    expect(isPickedWhenSized('unit-lb', UnitType.Count, '5')).toBe(true);
  });

  it('asks nothing of a size not stated, or left behind on a measure', () => {
    expect(isPickedWhenSized(null, UnitType.Count, '')).toBe(true);
    expect(isPickedWhenSized(null, UnitType.Weight, '5')).toBe(true);
  });

  it('counts packages whole once a size is stated', () => {
    expect(isWholeWhenSized('1 1/2', UnitType.Count, '5')).toBe(false);
    expect(isWholeWhenSized('2', UnitType.Count, '5')).toBe(true);
  });

  it('takes a part of a count with nothing stated inside', () => {
    expect(isWholeWhenSized('1 1/2', UnitType.Count, '')).toBe(true);
  });

  it('takes a part of a measure', () => {
    expect(isWholeWhenSized('1 1/2', UnitType.Weight, '5')).toBe(true);
  });
});
