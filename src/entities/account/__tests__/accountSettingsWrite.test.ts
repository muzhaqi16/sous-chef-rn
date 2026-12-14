import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { isRecord } from '#utils/isRecord';
import { mirroredSettings } from '#store/accessors';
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
      landed = await result.current.updateSettings({ storeMode: false });
    });

    expect(landed).toBe(true);
    expect(mirroredSettings().storeMode).toBe(false);
    expect(result.current.settings?.storeMode).toBe(false);
    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      { input: { shopping: { storeMode: false } } },
    ]);
  });

  it('puts the change back when the server refuses it', async () => {
    const { result } = await renderWriter(
      new EdgeServer().answers(UpdateUserPreferencesDocument, refusal),
    );

    let landed = true;
    await act(async () => {
      landed = await result.current.updateSettings({ budgetAndPrices: true });
    });

    expect(landed).toBe(false);
    expect(mirroredSettings().budgetAndPrices).toBeNull();
    expect(result.current.settings?.budgetAndPrices).toBeNull();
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
        sentIn(variables, 'shopping', 'budgetAndPrices') === false
          ? { updateSettings: null }
          : refusal,
      );
    const { result } = await renderWriter(server);

    let both: Promise<unknown> = Promise.resolve();
    act(() => {
      both = Promise.all([
        result.current.updateSettings({ budgetAndPrices: true }),
        result.current.updateSettings({ budgetAndPrices: false }),
      ]);
    });
    await server.release(UpdateUserPreferencesDocument);
    await act(async () => {
      await both;
    });

    expect(mirroredSettings().budgetAndPrices).toBe(false);
    expect(result.current.settings?.budgetAndPrices).toBe(false);
  });
});
