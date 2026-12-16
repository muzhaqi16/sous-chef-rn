import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { useStore } from '#store';
import { useFormatCurrency } from '../useMoney';

afterEach(() => {
  useStore.setState({ isOnline: true });
});

describe('useFormatCurrency', () => {
  it('shows money at the precision the server states', () => {
    const { result } = renderHookOnDevice(useFormatCurrency, {
      seed: [
        theReference({
          currencies: [{ id: 'idr', currencyCode: 'IDR', decimalPlaces: 2 }],
        }),
      ],
    });

    expect(result.current(15000, 'IDR')).toContain('15,000.00');
  });

  it('shows a cost in a retired currency offline, at its own precision', () => {
    useStore.setState({ isOnline: false });
    const { result } = renderHookOnDevice(useFormatCurrency, {
      seed: [
        theReference({
          currencies: [
            {
              id: 'eur',
              currencyCode: 'EUR',
              decimalPlaces: 2,
              isActive: true,
            },
            {
              id: 'ltl',
              currencyCode: 'LTL',
              decimalPlaces: 0,
              isActive: false,
            },
          ],
        }),
      ],
    });

    const shown = result.current(15000, 'LTL');
    expect(shown).toContain('15,000');
    expect(shown).not.toContain('15,000.00');
  });
});
