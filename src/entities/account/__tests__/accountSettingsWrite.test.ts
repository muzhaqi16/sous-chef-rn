import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { isRecord } from '#utils/isRecord';
import { mirroredSettings } from '#store/accessors';
import { useStore } from '#store';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import type { UnitSystem } from '#entities/account/domain/account';
import { useAccount, useUpdateSettings } from '../accountData';

/** The server refuses the change as invalid. */
const refusal: AnswerOf<typeof UpdateUserPreferencesDocument> = {
  updateSettings: {
    __typename: 'ValidationError',
    code: 'VALIDATION_FAILED',
    disposition: 'FAIL',
    message: 'Not a setting',
    issues: [{ path: 'shopping' }],
  },
};

/** The server accepts a unit system, stating the account's row it lands on. */
const accepted = (
  system: UnitSystem,
): AnswerOf<typeof UpdateUserPreferencesDocument> => {
  const settings = { id: 'settings-1', preferredUnitSystem: system };
  return {
    updateSettings: {
      __typename: 'UpdateSettingsPayload',
      userSettings: { ...settings, user: { id: 'user-1', settings } },
    },
  };
};

/** What a request sends for `key` in its input's `group`. */
const sentIn = (
  variables: Record<string, unknown>,
  group: string,
  key: string,
): unknown => {
  const { input } = variables;
  const values = isRecord(input) ? input[group] : null;
  return isRecord(values) ? values[key] : undefined;
};

/** The writer beside the account's settings as they show, over `server`. */
async function renderWriter(server: EdgeServer) {
  const rendered = renderHookOnDevice(
    () => ({
      ...useUpdateSettings(),
      settings: useAccount().account?.settings,
    }),
    {
      seed: [anAccount({ id: 'user-1', pricesOn: null })],
      link: server.link,
    },
  );
  await drainTimers();
  return rendered;
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("the account's settings write", () => {
  // Offline: the switch is off at once and the change is sent on reconnect.
  it('applies a change at once and keeps it while it waits in the queue', async () => {
    // What the offline queue resolves a held write with: no payload.
    const server = new EdgeServer().answers(UpdateUserPreferencesDocument, {
      updateSettings: null,
    });
    const { result } = await renderWriter(server);

    let landed = false;
    await act(async () => {
      landed = await result.current.updateSettings({
        isStoreModeEnabled: false,
      });
    });

    expect(landed).toBe(true);
    expect(mirroredSettings().isStoreModeEnabled).toBe(false);
    expect(result.current.settings?.isStoreModeEnabled).toBe(false);
    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      { input: { shopping: { isStoreModeEnabled: false } } },
    ]);
  });

  it('puts the change back when the server refuses it', async () => {
    const { result } = await renderWriter(
      new EdgeServer().answers(UpdateUserPreferencesDocument, refusal),
    );

    let landed = true;
    await act(async () => {
      landed = await result.current.updateSettings({
        isBudgetAndPricesEnabled: true,
      });
    });

    expect(landed).toBe(false);
    expect(mirroredSettings().isBudgetAndPricesEnabled).toBeNull();
    expect(result.current.settings?.isBudgetAndPricesEnabled).toBeNull();
  });

  // `profile/account-settings` § The latest change wins.
  it('ends on the last of two quick changes, never showing the first again', async () => {
    const server = new EdgeServer()
      .holds(UpdateUserPreferencesDocument, { times: 1 })
      .answersFrom(UpdateUserPreferencesDocument, variables =>
        accepted(
          sentIn(variables, 'regional', 'preferredUnitSystem') === 'IMPERIAL'
            ? 'IMPERIAL'
            : 'METRIC',
        ),
      );
    const { result } = await renderWriter(server);

    let both: Promise<unknown> = Promise.resolve();
    act(() => {
      both = Promise.all([
        result.current.updateSettings({ preferredUnitSystem: 'METRIC' }),
        result.current.updateSettings({ preferredUnitSystem: 'IMPERIAL' }),
      ]);
    });
    expect(result.current.settings?.preferredUnitSystem).toBe('IMPERIAL');

    await server.release(UpdateUserPreferencesDocument);
    await act(async () => {
      await both;
    });

    expect(result.current.settings?.preferredUnitSystem).toBe('IMPERIAL');
  });

  it('leaves a later change standing when an earlier one is refused', async () => {
    // The first is refused; the later one waits in the queue.
    const server = new EdgeServer()
      .holds(UpdateUserPreferencesDocument, { times: 1 })
      .answersFrom(UpdateUserPreferencesDocument, variables =>
        sentIn(variables, 'shopping', 'isBudgetAndPricesEnabled') === false
          ? { updateSettings: null }
          : refusal,
      );
    const { result } = await renderWriter(server);

    let both: Promise<unknown> = Promise.resolve();
    act(() => {
      both = Promise.all([
        result.current.updateSettings({ isBudgetAndPricesEnabled: true }),
        result.current.updateSettings({ isBudgetAndPricesEnabled: false }),
      ]);
    });
    await server.release(UpdateUserPreferencesDocument);
    await act(async () => {
      await both;
    });

    expect(mirroredSettings().isBudgetAndPricesEnabled).toBe(false);
    expect(result.current.settings?.isBudgetAndPricesEnabled).toBe(false);
  });
});

// `profile/saved-settings` § A change applies at once and is saved when online.
describe('settings changed offline', () => {
  beforeEach(() => {
    jest.useRealTimers();
  });

  afterEach(() => {
    useStore.setState({ isOnline: true, apiReachable: null });
  });

  /** The writer over the app's own links, its queue included, offline. */
  const renderQueuedWriter = (server: EdgeServer) => {
    const rendered = renderHookOnDevice(
      () => ({
        ...useUpdateSettings(),
        settings: useAccount().account?.settings,
      }),
      {
        seed: [
          anAccount({
            id: 'user-1',
            readsIn: 'METRIC',
            settings: { isTutorialsEnabled: false },
          }),
        ],
        link: server.link,
        realLinks: true,
      },
    );
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });
    return rendered;
  };

  /** The server takes each change. */
  const takesChanges = () =>
    new EdgeServer().answers(UpdateUserPreferencesDocument, {
      updateSettings: {
        __typename: 'UpdateSettingsPayload',
        userSettings: { __typename: 'UserSettings', id: 'settings-1' },
      },
    });

  const backOnline = async () => {
    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    await queueDrained();
  };

  it('sends only the last of two changes to one setting', async () => {
    const server = takesChanges();
    const { result } = renderQueuedWriter(server);

    await act(async () => {
      await result.current.updateSettings({ preferredUnitSystem: 'IMPERIAL' });
      await result.current.updateSettings({ preferredUnitSystem: 'SYSTEM' });
    });
    expect(result.current.settings?.preferredUnitSystem).toBe('SYSTEM');
    await backOnline();

    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      { input: { regional: { preferredUnitSystem: 'SYSTEM' } } },
    ]);
  });

  it('still shows and sends what a later change leaves of an earlier one', async () => {
    const server = takesChanges();
    const { result } = renderQueuedWriter(server);

    await act(async () => {
      await result.current.updateSettings({
        isTutorialsEnabled: true,
        preferredUnitSystem: 'SYSTEM',
      });
      await result.current.updateSettings({ preferredUnitSystem: 'IMPERIAL' });
    });
    expect(result.current.settings).toMatchObject({
      isTutorialsEnabled: true,
      preferredUnitSystem: 'IMPERIAL',
    });
    await backOnline();

    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      { input: { ui: { isTutorialsEnabled: true } } },
      { input: { regional: { preferredUnitSystem: 'IMPERIAL' } } },
    ]);
  });
});
