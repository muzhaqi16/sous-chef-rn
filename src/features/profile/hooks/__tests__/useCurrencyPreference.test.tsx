import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { useSettingsMirror } from '#bootstrap/useSettingsMirror';
import { DEFAULT_CURRENCY } from '#entities/currency/domain/currency';
import { useAccount } from '#entities/account/accountData';
import { translateIn } from '#i18n';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import type { AlertButton } from '#platform/presenters';
import { alertService } from '#services/alertService';
import { handleStoreRehydration, useStore, type RootState } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { useCurrencyPreference } from '../useCurrencyPreference';

const t = translateIn('profile');

beforeEach(() => {
  jest.clearAllMocks();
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
  useStore.setState({
    user: null,
    preferredCurrency: DEFAULT_CURRENCY,
    isOnline: true,
  });
});

/** How the server takes the settings write. */
type Update = 'applied' | 'refused' | 'unreachable';

/** Two currencies anyone may choose, and one retired. */
const CURRENCIES = theReference({
  currencies: [
    {
      id: 'c-usd',
      currencyCode: 'USD',
      name: 'US Dollar',
      symbol: '$',
      isActive: true,
    },
    {
      id: 'c-eur',
      currencyCode: 'EUR',
      name: 'Euro',
      symbol: '€',
      isActive: true,
    },
    {
      id: 'c-ltl',
      currencyCode: 'LTL',
      name: 'Litas',
      symbol: 'Lt',
      isActive: false,
    },
  ],
});

/** The account's settings, its money in dollars. */
const IN_DOLLARS = anAccount({
  id: 'user-1',
  settings: { preferredCurrency: 'USD' },
});

/** The answer to an accepted pick of euros: it states the account's row. */
const settingsInEuros = { id: 'settings-1', preferredCurrency: 'EUR' };
const ACCEPTED = {
  updateSettings: {
    __typename: 'UpdateSettingsPayload',
    userSettings: {
      ...settingsInEuros,
      user: { id: 'user-1', settings: settingsInEuros },
    },
  },
} as const;

/** A server taking the settings write as `update`. */
function serverFor(update: Update): EdgeServer {
  const server = new EdgeServer();
  if (update === 'unreachable') {
    return server.fails(
      UpdateUserPreferencesDocument,
      new NetworkRequestError('Network request failed'),
    );
  }
  return server.answers(
    UpdateUserPreferencesDocument,
    update === 'applied'
      ? ACCEPTED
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

/** The picker on a device that mirrors the account's settings, as a session does. */
function useCurrencyBesideTheMirror() {
  useSettingsMirror();
  return {
    ...useCurrencyPreference(),
    onRow: useAccount().account?.settings?.preferredCurrency,
  };
}

/**
 * The picker on a device whose server takes the settings write as `update`.
 * `realLinks` sends through the app's links, its offline queue included.
 */
function renderCurrency(update: Update, { realLinks = false } = {}) {
  const server = serverFor(update);
  const rendered = renderHookOnDevice(useCurrencyBesideTheMirror, {
    link: server.link,
    seed: [CURRENCIES, IN_DOLLARS],
    realLinks,
  });
  return {
    ...rendered,
    sent: () => server.requestsFor(UpdateUserPreferencesDocument),
    answered: () => server.answered(UpdateUserPreferencesDocument),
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

/** Picks euros and confirms the prompt. */
function pickEuros(picker: {
  current: { selectCurrency: (code: string) => void };
}) {
  act(() => picker.current.selectCurrency('EUR'));
  act(() => confirmPick());
}

const mirror = () => useStore.getState().preferredCurrency;

/** What a relaunch restores: the persisted slice, through JSON, rehydrated. */
function relaunchedSlice(): RootState {
  const { partialize } = useStore.persist.getOptions();
  const restored = {
    ...JSON.parse(JSON.stringify(partialize!(useStore.getState()))),
    setHydrated: jest.fn(),
  } as RootState;
  handleStoreRehydration(restored, undefined);
  return restored;
}

describe('useCurrencyPreference', () => {
  it.each([
    ['loading', true],
    ['offline', false],
  ] as const)(
    'reads as %s until the device holds the currencies',
    (state, isOnline) => {
      useStore.setState({ isOnline, apiReachable: null });
      const { result } = renderHookOnDevice(() => useCurrencyPreference());

      expect(result.current.optionsState).toBe(state);
    },
  );

  it('offers the active currencies and labels the one the account holds', () => {
    const { result } = renderCurrency('applied');

    expect(result.current.preferredCurrency).toBe('USD');
    expect(result.current.currentLabel).toBe('USD ($)');
    expect(result.current.options).toEqual([
      { value: 'EUR', label: 'EUR — Euro (€)' },
      { value: 'USD', label: 'USD — US Dollar ($)' },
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

  it("shows the pick at once and writes it to the account's settings", async () => {
    const { result, sent, answered } = renderCurrency('applied');

    pickEuros(result);
    // Ahead of the round trip: the money on screen re-denominates at once.
    expect(result.current.preferredCurrency).toBe('EUR');

    await answered();

    // The settings' own currency, sent as is.
    expect(sent()).toEqual([
      { input: { regional: { preferredCurrency: 'EUR' } } },
    ]);
    expect(result.current.onRow).toBe('EUR');
    expect(result.current.preferredCurrency).toBe('EUR');
    // Only the confirmation prompt: a saved pick raises no alert of its own.
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });

  it('keeps a pick the server took through a relaunch', async () => {
    const first = renderCurrency('applied');

    pickEuros(first.result);
    await first.answered();

    // The answer is the account's row, which every launch reads.
    expect(first.result.current.onRow).toBe('EUR');

    // Relaunched: the store comes back from what it persisted, and the mirror
    // mounts again over the account's row.
    const restored = relaunchedSlice();
    first.unmount();
    act(() => {
      useStore.setState(restored);
    });
    const second = renderHookOnDevice(useCurrencyBesideTheMirror);

    expect(second.result.current.preferredCurrency).toBe('EUR');
  });

  it('puts the currency back and says so when the server refuses the pick', async () => {
    const { result, sent, answered } = renderCurrency('refused');

    pickEuros(result);
    await answered();

    // The prompt, then the failure.
    expect(alertService.alert).toHaveBeenCalledTimes(2);
    expect(sent()).toHaveLength(1);
    expect(result.current.onRow).toBe('USD');
    expect(result.current.preferredCurrency).toBe('USD');
    expect(mirror()).toBe('USD');
  });

  it('puts the currency back and says so when the write cannot reach the server', async () => {
    const { result, sent, answered } = renderCurrency('unreachable', {
      realLinks: true,
    });

    pickEuros(result);
    await answered();

    // Never queued for later: the send failed, so the pick is undone.
    expect(sent()).toHaveLength(1);
    expect(result.current.onRow).toBe('USD');
    expect(mirror()).toBe('USD');
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('settings.updateFailed'),
    );
  });

  it('keeps no pick made offline, and says so', async () => {
    const { result, sent } = renderCurrency('applied', { realLinks: true });
    act(() => {
      useStore.setState({ isOnline: false });
    });

    pickEuros(result);
    // Offline the write is refused before it sends: its continuation runs.
    await act(async () => undefined);

    expect(sent()).toEqual([]);
    expect(result.current.onRow).toBe('USD');
    expect(mirror()).toBe('USD');
    // The prompt, then why nothing was saved.
    expect(alertService.alert).toHaveBeenCalledTimes(2);
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('errors.codes.needsConnection'),
    );
  });
});
