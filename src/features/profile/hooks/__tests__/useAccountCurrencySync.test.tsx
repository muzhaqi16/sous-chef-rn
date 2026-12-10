import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import {
  useFormatCurrency,
  usePreferredCurrency,
} from '#hooks/settings/useMoney';
import { DEFAULT_CURRENCY } from '#domain/currency';
import { useStore } from '#store';
import { useAccountCurrencySync } from '../useAccountCurrencySync';

beforeEach(() => {
  jest.useFakeTimers();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'ada@example.com',
      emailVerified: true,
      onBoarded: true,
      preferredCurrency: 'USD',
    },
    preferredCurrency: 'USD',
  });
});

afterEach(() => {
  jest.useRealTimers();
  useStore.setState({
    user: null,
    preferredCurrency: DEFAULT_CURRENCY,
    isOnline: true,
  });
});

/** The account's settings holding `preferredCurrency`; null is none. */
const holding = (preferredCurrency: string | null, compactMode = false) =>
  anAccount({
    settings: preferredCurrency ? { preferredCurrency, compactMode } : null,
  });

/** What a money surface reads. */
function useSyncedCurrency() {
  useAccountCurrencySync();
  return { currency: usePreferredCurrency(), money: useFormatCurrency() };
}

const persisted = () => useStore.getState().user?.preferredCurrency;

describe('useAccountCurrencySync', () => {
  it('shows a currency changed on another device once its feed lands it', () => {
    const { result } = renderHookOnDevice(useSyncedCurrency, {
      seed: [holding('GBP')],
    });
    // The persisted record follows, so the next launch opens in it too.
    expect(result.current.currency).toBe('GBP');
    expect(persisted()).toBe('GBP');

    act(() => holding('EUR').land());

    expect(result.current.currency).toBe('EUR');
    expect(persisted()).toBe('EUR');
  });

  it('shows money at the precision the server states', () => {
    const { result } = renderHookOnDevice(useSyncedCurrency, {
      seed: [
        holding('IDR'),
        theReference({
          currencies: [{ id: 'idr', code: 'IDR', decimalPlaces: 2 }],
        }),
      ],
    });

    expect(result.current.money(15000, 'IDR')).toContain('15,000.00');
  });

  it('shows a cost in a retired currency offline, at its own precision', () => {
    useStore.setState({ isOnline: false });
    const { result } = renderHookOnDevice(useSyncedCurrency, {
      seed: [
        holding('EUR'),
        theReference({
          currencies: [
            { id: 'eur', code: 'EUR', decimalPlaces: 2, isActive: true },
            { id: 'ltl', code: 'LTL', decimalPlaces: 0, isActive: false },
          ],
        }),
      ],
    });

    const shown = result.current.money(15000, 'LTL');
    expect(shown).toContain('15,000');
    expect(shown).not.toContain('15,000.00');
  });

  // The region default may still apply to it; nothing here states a currency.
  it('leaves an account with no settings as it is', () => {
    const { result } = renderHookOnDevice(useSyncedCurrency, {
      seed: [holding(null)],
    });

    expect(result.current.currency).toBe('USD');
    expect(persisted()).toBe('USD');
  });

  it('does not undo a pick still on its way to the server', () => {
    const { result } = renderHookOnDevice(useSyncedCurrency, {
      seed: [holding('GBP')],
    });
    expect(result.current.currency).toBe('GBP');

    // `useCurrencyPreference` moves the mirror ahead of its write; the row
    // changes again before the pick lands, its currency still the old one.
    act(() => useStore.getState().setPreferredCurrency('EUR'));
    act(() => holding('GBP', true).land());

    expect(useStore.getState().preferredCurrency).toBe('EUR');
  });
});
