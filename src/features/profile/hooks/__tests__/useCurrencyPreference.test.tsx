import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { GetCurrenciesDocument } from '#features/profile/graphql/currency.generated';
import { alertService } from '#services/alertService';
import type { AlertButton } from '#platform/presenters';
import { DEFAULT_CURRENCY } from '#utils/formatters/number';
import { useStore } from '#store';
import { t } from '#i18n';
import { useCurrencyPreference } from '../useCurrencyPreference';

const ACCOUNT = {
  id: 'user-1',
  email: 'ada@example.com',
  emailVerified: true,
  onBoarded: true,
  preferredCurrency: 'USD',
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ user: ACCOUNT, preferredCurrency: 'USD' });
});

afterEach(() => {
  useStore.setState({ user: null, preferredCurrency: DEFAULT_CURRENCY });
});

/** How the server takes the settings write. */
type Update = 'applied' | 'refused' | 'unreachable';

/** A server listing two currencies and taking the settings write as `update`. */
function serverFor(update: Update): EdgeServer {
  const server = new EdgeServer().answers(GetCurrenciesDocument, {
    currencies: [
      {
        __typename: 'Currency',
        id: 'c-usd',
        code: 'USD',
        name: 'US Dollar',
        symbol: '$',
      },
      {
        __typename: 'Currency',
        id: 'c-eur',
        code: 'EUR',
        name: 'Euro',
        symbol: '€',
      },
    ],
  });
  if (update === 'unreachable') {
    return server.fails(
      UpdateUserPreferencesDocument,
      new Error('Network request failed'),
    );
  }
  return server.answers(
    UpdateUserPreferencesDocument,
    update === 'applied'
      ? {
          updateSettings: {
            __typename: 'UpdateSettingsPayload',
            userSettings: {
              __typename: 'UserSettings',
              id: 'settings-1',
              preferredCurrency: 'EUR',
            },
          },
        }
      : {
          updateSettings: {
            __typename: 'ValidationError',
            code: 'VALIDATION_FAILED',
            message: 'Unknown currency',
            issues: [{ path: 'regional.preferredCurrency' }],
          },
        },
  );
}

/** The hook on a device whose server takes the settings write as `update`. */
function renderCurrency(update: Update) {
  const server = serverFor(update);
  const rendered = renderHookOnDevice(() => useCurrencyPreference(), {
    link: server.link,
  });
  return {
    ...rendered,
    sent: () => server.requestsFor(UpdateUserPreferencesDocument),
  };
}

/** Confirms the "costs keep their currency" prompt the pick opened. */
function confirmPick() {
  const [title, body, buttons] = (alertService.alert as jest.Mock).mock
    .calls[0] as [string, string, AlertButton[]];
  expect(title).toBe(t('labels.currency'));
  expect(body).toBe(t('settings.currencyKeepsExisting'));
  const confirm = buttons.find(button => button.text === t('labels.confirm'));
  confirm?.onPress?.();
}

const mirror = () => useStore.getState().preferredCurrency;
const record = () => useStore.getState().user?.preferredCurrency;

/** The slice a relaunch restores, as it is written: through JSON. */
const persisted = (): { preferredCurrency?: string; user?: typeof ACCOUNT } => {
  const { partialize } = useStore.persist.getOptions();
  return JSON.parse(JSON.stringify(partialize!(useStore.getState())));
};

describe('useCurrencyPreference', () => {
  it('says the options could not be read, and asks again', async () => {
    const server = new EdgeServer().fails(
      GetCurrenciesDocument,
      new Error('no route to host'),
    );
    const { result } = renderHookOnDevice(() => useCurrencyPreference(), {
      link: server.link,
    });

    await server.answered(GetCurrenciesDocument);
    expect(result.current.optionsState).toBe('error');

    act(() => result.current.retryOptions());

    expect(server.requestsFor(GetCurrenciesDocument).length).toBeGreaterThan(1);
  });

  it('offers the active currencies and labels the one the account holds', async () => {
    const { result } = renderCurrency('applied');

    await drainTimers();
    expect(result.current.options).toHaveLength(2);

    expect(result.current.preferredCurrency).toBe('USD');
    expect(result.current.currentLabel).toBe('USD ($)');
    expect(result.current.options).toEqual([
      { value: 'USD', label: 'USD — US Dollar ($)' },
      { value: 'EUR', label: 'EUR — Euro (€)' },
    ]);
  });

  it('asks nothing and sends nothing when the pick is the current currency', () => {
    const { result, sent } = renderCurrency('applied');

    act(() => result.current.selectCurrency('USD'));

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });

  it('sends nothing until the pick is confirmed', () => {
    const { result, sent } = renderCurrency('applied');

    act(() => result.current.selectCurrency('EUR'));

    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual([]);
    expect(mirror()).toBe('USD');
  });

  it('writes the pick to the settings, and a saved pick reaches the record a relaunch restores', async () => {
    const { result, sent } = renderCurrency('applied');

    act(() => result.current.selectCurrency('EUR'));
    act(() => {
      confirmPick();
      // Ahead of the round trip: the money on screen re-denominates at once,
      // while the record waits for the write to be known to have landed.
      expect(mirror()).toBe('EUR');
      expect(record()).toBe('USD');
    });

    await drainTimers();
    expect(record()).toBe('EUR');

    // The settings' own currency, sent as is.
    expect(sent()).toEqual([
      { input: { regional: { preferredCurrency: 'EUR' } } },
    ]);

    expect(mirror()).toBe('EUR');
    expect(result.current.preferredCurrency).toBe('EUR');
    // Picked, saved, then relaunched: the record carries the pick, and the
    // record is what rehydration puts back over the mirror.
    expect(persisted().user?.preferredCurrency).toBe('EUR');
    expect(persisted().preferredCurrency).toBe('EUR');
    // Only the confirmation prompt: a saved pick raises no alert of its own.
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });

  it('restores the mirror and leaves the record alone when the server refuses the pick', async () => {
    const { result, sent } = renderCurrency('refused');

    act(() => result.current.selectCurrency('EUR'));
    act(() => confirmPick());

    // The refusal is reported: the prompt, then the failure.
    await drainTimers();
    expect(alertService.alert).toHaveBeenCalledTimes(2);

    expect(sent()).toHaveLength(1);
    expect(mirror()).toBe('USD');
    expect(record()).toBe('USD');
    expect(result.current.preferredCurrency).toBe('USD');
    expect(persisted().user?.preferredCurrency).toBe('USD');
  });

  it('restores the mirror and leaves the record alone when the write cannot be sent', async () => {
    const { result, sent } = renderCurrency('unreachable');

    act(() => result.current.selectCurrency('EUR'));
    act(() => confirmPick());

    await drainTimers();
    expect(alertService.alert).toHaveBeenCalledTimes(2);

    expect(sent()).toHaveLength(1);
    expect(mirror()).toBe('USD');
    expect(record()).toBe('USD');
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('settings.updateFailed'),
    );
  });
});
