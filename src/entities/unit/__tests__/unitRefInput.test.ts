import { unitRefInputOf } from '../unitRefInput';

describe('the unit a write states', () => {
  it('names a unit the server has named by its id', () => {
    expect(unitRefInputOf({ id: 'u-g', symbol: 'g' })).toEqual({ id: 'u-g' });
  });

  it('names a unit made on this device by its symbol', () => {
    expect(unitRefInputOf({ id: '', symbol: 'tbsp' })).toEqual({
      symbol: 'tbsp',
    });
  });

  it('names nothing when the device knows neither', () => {
    expect(unitRefInputOf({ id: '', symbol: '' })).toBeNull();
    expect(unitRefInputOf({ id: '' })).toBeNull();
  });
});
