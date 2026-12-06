import { act } from '@testing-library/react-native';
import { useApolloClient } from '@apollo/client/react';
import {
  recordMock,
  renderHookWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { GetCurrenciesDocument } from '#features/profile/graphql/currency.generated';
import {
  useFormatCurrency,
  usePreferredCurrency,
} from '#hooks/settings/useMoney';
import { DEFAULT_CURRENCY } from '#utils/formatters/number';
import { useStore } from '#store';
import { useAccountCurrencySync } from '../useAccountCurrencySync';

const ACCOUNT = {
  id: 'user-1',
  email: 'ada@example.com',
  emailVerified: true,
  onBoarded: true,
  preferredCurrency: 'USD',
};

beforeEach(() => {
  jest.useFakeTimers();
  openReplicaForSeeds();
  useStore.setState({ user: ACCOUNT, preferredCurrency: 'USD' });
});

afterEach(() => {
  dropReplicaForSeeds();
  jest.useRealTimers();
  useStore.setState({
    user: null,
    preferredCurrency: DEFAULT_CURRENCY,
    currencyDecimals: {},
  });
});

/** The account's row as its feed lands it; `null` is an account with no settings. */
const holdSettings = (
  preferredCurrency: string | null,
  { compactMode = false }: { compactMode?: boolean } = {},
) =>
  seedAccount({
    id: 'user-1',
    settings: preferredCurrency
      ? {
          __typename: 'UserSettings',
          id: 'settings-1',
          preferredCurrency,
          compactMode,
        }
      : null,
  });

/** The currency table as the server holds it: rupiah at `places`. */
const tableRead = (places: number, { once = false } = {}) =>
  recordMock(GetCurrenciesDocument, {
    data: {
      currencies: [
        {
          __typename: 'Currency',
          id: 'idr',
          code: 'IDR',
          decimalPlaces: places,
        },
      ],
    },
    ...(once && { maxUsageCount: 1 }),
  });

/** What a money surface reads, beside the client the resync drives. */
function useSyncedCurrency() {
  useAccountCurrencySync();
  return {
    currency: usePreferredCurrency(),
    money: useFormatCurrency(),
    client: useApolloClient(),
  };
}

/** What `RefetchEventManager` runs on foreground, reconnect or a drained queue: the table's re-read. */
const resync = (client: ReturnType<typeof useApolloClient>) =>
  drained(() => client.refetchQueries({ include: 'active' }));

describe('useAccountCurrencySync', () => {
  it('shows a currency changed on another device once its feed lands it', async () => {
    holdSettings('GBP');
    const { result } = renderHookWithApollo(useSyncedCurrency, {
      operationMocks: [],
    });
    expect(result.current.currency).toBe('GBP');

    act(() => holdSettings('EUR'));

    expect(result.current.currency).toBe('EUR');
    // The persisted record follows, so the next launch opens in it too.
    expect(useStore.getState().user?.preferredCurrency).toBe('EUR');
  });

  it("shows money at the precision the server states, and follows the admin's change", async () => {
    holdSettings('IDR');
    const before = tableRead(2, { once: true });
    const after = tableRead(0);
    const { result } = renderHookWithApollo(useSyncedCurrency, {
      operationMocks: [before.mock, after.mock],
    });
    await drainTimers();
    expect(result.current.money(15000, 'IDR')).toContain('15,000.00');

    await resync(result.current.client);

    await drainTimers();
    expect(result.current.money(15000, 'IDR')).not.toMatch(/15,000\.\d/);
  });

  it('writes nothing when a resync answers with the same table', async () => {
    holdSettings('IDR');
    const table = tableRead(0);
    const { result } = renderHookWithApollo(useSyncedCurrency, {
      operationMocks: [table.mock],
    });
    await drainTimers();
    const held = useStore.getState().currencyDecimals;

    await resync(result.current.client);

    await drainTimers();
    expect(table.fired).toHaveLength(2);
    expect(useStore.getState().currencyDecimals).toBe(held);
  });

  it('takes the currency the settings hold when this device last had another', () => {
    holdSettings('GBP');
    const { result } = renderHookWithApollo(useSyncedCurrency, {
      operationMocks: [],
    });

    expect(result.current.currency).toBe('GBP');
    expect(useStore.getState().user?.preferredCurrency).toBe('GBP');
  });

  // The region default may still apply to it; nothing here states a currency.
  it('leaves an account with no settings as it is', () => {
    holdSettings(null);
    const { result } = renderHookWithApollo(useSyncedCurrency, {
      operationMocks: [],
    });

    expect(result.current.currency).toBe('USD');
    expect(useStore.getState().user?.preferredCurrency).toBe('USD');
  });

  it('does not undo a pick still on its way to the server', () => {
    holdSettings('GBP');
    const { result } = renderHookWithApollo(useSyncedCurrency, {
      operationMocks: [],
    });
    expect(result.current.currency).toBe('GBP');

    // `useCurrencyPreference` moves the mirror ahead of its write; the row
    // changes again before the pick lands, its currency still the old one.
    act(() => useStore.getState().setPreferredCurrency('EUR'));
    act(() => holdSettings('GBP', { compactMode: true }));

    expect(useStore.getState().preferredCurrency).toBe('EUR');
  });
});
