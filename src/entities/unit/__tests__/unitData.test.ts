import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { useUnits } from '../unitData';

describe('the units on the device', () => {
  it('reads the units in their order', () => {
    const { result } = renderHookOnDevice(useUnits, {
      seed: [
        theReference({
          units: [
            { id: 'u-cup', name: 'cup', symbol: 'cup', sortOrder: 2 },
            { id: 'u-lb', name: 'pound', symbol: 'lb', sortOrder: 1 },
          ],
        }),
      ],
    });

    expect(result.current?.map(unit => unit.symbol)).toEqual(['lb', 'cup']);
  });

  it('has none to read before the reference data is held', () => {
    const { result } = renderHookOnDevice(useUnits);

    expect(result.current).toBeNull();
  });
});
