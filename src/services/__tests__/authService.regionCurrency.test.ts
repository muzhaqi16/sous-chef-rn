// The region currency default: an account with no settings has never been
// denominated, so it is denominated from the device, once, and only when the
// write is known to have landed.
//
// A refused `updateSettings` answers an error member rather than failing, so
// latching the "applied" flag before reading that outcome leaves the account
// showing a currency the server never recorded, with every cost it takes
// denominated in the one it did — and no second attempt, ever.

jest.mock('#native/storage/keychain', () => ({
  clearCredentials: jest.fn(),
  hasCredentials: jest.fn().mockResolvedValue(false),
  loadCredentials: jest.fn(),
  getLastBiometricEmail: jest.fn(),
  saveCredentials: jest.fn(),
  getBiometricCapability: jest.fn().mockResolvedValue({ isAvailable: false }),
}));

import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer, type AnswerOf } from '#/test-utils/builders/edgeServer';
import { withDeadline } from '#/test-utils/cacheWaits';
import { heldAccountRow } from '#entities/account/accountRow';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { LoginDocument } from '#operations/auth/auth.generated';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { authService } from '#services/authService';
import { useStore } from '#store';

const USER_ID = 'u1';

const runtimeOptions = Intl.DateTimeFormat.prototype.resolvedOptions;

/** The device's locale, as the runtime reports it; its region names a currency. */
const deviceLocale = (locale: string) => {
  jest
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...runtimeOptions.call(this), locale };
    });
};

type State = ReturnType<typeof useStore.getState>;

/** Resolves once `holds` is true of the store, now or at a later change. */
const untilStore = (
  holds: (state: State) => boolean,
  what: string,
): Promise<void> =>
  withDeadline(
    done => {
      if (holds(useStore.getState())) done();
      return useStore.subscribe(state => {
        if (holds(state)) done();
      });
    },
    () => `the store never came to ${what}`,
  );

const applied = (state: State) =>
  state.getUserNavigationState(USER_ID)?.currencyDefaultApplied === true;

let server: EdgeServer;

/** Signs in an account whose settings state `preferredCurrency`, or none. */
const signIn = (preferredCurrency: string | null) => {
  server.answers(LoginDocument, {
    login: {
      __typename: 'AuthPayload',
      session: { accessToken: 'access', refreshToken: 'refresh' },
      user: {
        __typename: 'User',
        id: USER_ID,
        email: 'ada@example.com',
        isEmailVerified: true,
        isOnboarded: true,
        settings:
          preferredCurrency === null
            ? null
            : {
                __typename: 'UserSettings',
                id: 'settings-1',
                preferredCurrency,
              },
      },
    },
  });
  return authService.login({ email: 'ada@example.com', password: 'pw-12345' });
};

const ACCEPTED: AnswerOf<typeof UpdateUserPreferencesDocument> = {
  updateSettings: {
    __typename: 'UpdateSettingsPayload',
    userSettings: {
      __typename: 'UserSettings',
      id: 'settings-1',
      user: {
        __typename: 'User',
        id: USER_ID,
        email: 'ada@example.com',
        settings: {
          __typename: 'UserSettings',
          id: 'settings-1',
          preferredCurrency: 'EUR',
        },
      },
    },
  },
};

const REFUSED: AnswerOf<typeof UpdateUserPreferencesDocument> = {
  updateSettings: {
    __typename: 'ValidationError',
    code: ErrorCode.ValidationFailed,
    issues: [{ path: 'x' }],
  },
};

/** The settings writes the server received. */
const settingsWrites = () => server.requestsFor(UpdateUserPreferencesDocument);

afterEach(() => {
  jest.restoreAllMocks();
});

beforeEach(() => {
  jest.clearAllMocks();
  // Germany, whose currency is EUR.
  deviceLocale('de-DE');
  useStore.getState().clearAuth();
  useStore.setState({ preferredCurrency: 'USD', userNavigationStates: {} });
  server = new EdgeServer();
  deviceClient({ server });
});

describe('the region currency default', () => {
  it('denominates an account that has no settings yet', async () => {
    server.answers(UpdateUserPreferencesDocument, ACCEPTED);

    await signIn(null);
    await untilStore(applied, 'hold the default applied');

    expect(useStore.getState().preferredCurrency).toBe('EUR');
    // The settings' own currency, sent raw: never queued behind a currency
    // the account does not hold.
    expect(settingsWrites()).toEqual([
      { input: { regional: { preferredCurrency: 'EUR' } } },
    ]);
  });

  it("lands the answer's account row, so the settings read it", async () => {
    server.answers(UpdateUserPreferencesDocument, ACCEPTED);

    await signIn(null);
    await untilStore(applied, 'hold the default applied');

    expect(heldAccountRow(USER_ID)?.settings?.preferredCurrency).toBe('EUR');
  });

  it.each(['USD', 'GBP'])(
    'never infers over an account whose settings state %s',
    async stated => {
      // `USD` is the app's own default, and still a currency the account
      // holds: having settings at all is what says it was denominated. The
      // default is set before its write is sent, so a sign-in that resolves
      // with no `EUR` shown sent none.
      await signIn(stated);

      expect(useStore.getState().preferredCurrency).toBe(stated);
      expect(settingsWrites()).toEqual([]);
      expect(applied(useStore.getState())).toBe(false);
    },
  );

  it('reverts and stays unapplied when the write is refused', async () => {
    server.answers(UpdateUserPreferencesDocument, REFUSED);

    await signIn(null);
    await server.answered(UpdateUserPreferencesDocument);
    await untilStore(
      state => state.preferredCurrency === 'USD',
      'hold USD again',
    );

    expect(settingsWrites()).toHaveLength(1);
    expect(applied(useStore.getState())).toBe(false);
    expect(heldAccountRow(USER_ID)?.settings?.preferredCurrency).not.toBe(
      'EUR',
    );
  });

  it('reverts and stays unapplied when the write cannot be sent', async () => {
    // Offline is the state this runs in most often. An unreverted local value
    // shows a currency the server never recorded.
    server.fails(
      UpdateUserPreferencesDocument,
      new Error('Network request failed'),
    );

    await signIn(null);
    await server.answered(UpdateUserPreferencesDocument);
    await untilStore(
      state => state.preferredCurrency === 'USD',
      'hold USD again',
    );

    expect(settingsWrites()).toHaveLength(1);
    expect(applied(useStore.getState())).toBe(false);
    expect(heldAccountRow(USER_ID)?.settings?.preferredCurrency).not.toBe(
      'EUR',
    );
  });

  it('does not run again once it has been applied', async () => {
    useStore
      .getState()
      .setUserNavigationState(USER_ID, { currencyDefaultApplied: true });

    await signIn(null);

    expect(useStore.getState().preferredCurrency).toBe('USD');
    expect(settingsWrites()).toEqual([]);
  });

  it('does nothing where the device names no currency', async () => {
    // A language with no region says nothing of a currency.
    deviceLocale('sq');

    await signIn(null);

    expect(useStore.getState().preferredCurrency).toBe('USD');
    expect(settingsWrites()).toEqual([]);
  });
});
