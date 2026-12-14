import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { useCurrencies } from '../currencyData';

describe('the currencies on the device', () => {
  it('reads a retired currency beside the live ones', () => {
    const { result } = renderHookOnDevice(useCurrencies, {
      seed: [
        theReference({
          currencies: [
            { id: 'cur-all', code: 'ALL', decimalPlaces: 0, isActive: false },
            { id: 'cur-eur', code: 'EUR', decimalPlaces: 2, isActive: true },
          ],
        }),
      ],
    });

    expect(
      result.current?.map(({ code, decimalPlaces, isActive }) => ({
        code,
        decimalPlaces,
        isActive,
      })),
    ).toEqual([
      { code: 'ALL', decimalPlaces: 0, isActive: false },
      { code: 'EUR', decimalPlaces: 2, isActive: true },
    ]);
  });
});
