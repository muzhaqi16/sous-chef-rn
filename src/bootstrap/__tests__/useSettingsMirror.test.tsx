import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { DEFAULT_CURRENCY } from '#entities/currency/domain/currency';
import { useStore } from '#store';
import { useSettingsMirror } from '../useSettingsMirror';

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'ada@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    preferredCurrency: 'USD',
  });
});

afterEach(() => {
  useStore.setState({ user: null, preferredCurrency: DEFAULT_CURRENCY });
});

/** What a money surface reads, under the mirror a session keeps. */
function useMirroredCurrency() {
  useSettingsMirror();
  return usePreferredCurrency();
}

describe('useSettingsMirror', () => {
  it('shows a currency changed on another device once its feed lands it', () => {
    const { result } = renderHookOnDevice(useMirroredCurrency, {
      seed: [anAccount({ settings: { preferredCurrency: 'GBP' } })],
    });
    expect(result.current).toBe('GBP');

    act(() =>
      anAccount({
        settings: { preferredCurrency: 'EUR' },
        mirrored: false,
      }).land(),
    );

    expect(result.current).toBe('EUR');
  });

  // The region default may still apply to it; nothing here states a currency.
  it('leaves the currency alone for an account with no settings', () => {
    const { result } = renderHookOnDevice(useMirroredCurrency, {
      seed: [anAccount({ settings: null })],
    });

    expect(result.current).toBe('USD');
  });
});
