import { createElement, type ReactNode } from 'react';
import { ApolloProvider } from '@apollo/client/react';
import { act, renderHook } from '@testing-library/react-native';
import {
  OTHER_USER,
  ListSyncHarness,
  USER,
} from '#/test-utils/listSyncHarness';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { useConfigurableSettings } from '#features/profile/screens/useConfigurableSettings';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { authService } from '#services/authService';

/**
 * `sync/offline-writes`: unsent changes belong to their account. A session end
 * keeps them for that account's next sign-in, and a sign-out discards them
 * after saying how many there are.
 */

jest.mock('#apollo/links/index', () => ({
  createLink: () =>
    jest
      .requireActual<typeof import('#/test-utils/listSyncHarness')>(
        '#/test-utils/listSyncHarness',
      )
      .harnessLink(),
}));

let harness: ListSyncHarness;
const realFetch = globalThis.fetch;

beforeEach(() => {
  harness = new ListSyncHarness();
  // The refresh-token revoke every session end sends finds no network.
  globalThis.fetch = jest.fn(() =>
    Promise.reject(new TypeError('Network request failed')),
  );
});

afterEach(async () => {
  await harness.stop();
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

/** Milk ticked offline, and not sent. */
async function tickedOffline() {
  const [milk] = harness.server.holds('Milk');
  await harness.boot();
  harness.offline();
  await harness.act(view => view.toggleItem(milk!.id));
  await harness.until(
    view => view.bought.some(line => line.id === milk!.id),
    'Milk ticked',
  );
  return milk!;
}

describe('Unsent changes stay with their account', () => {
  it('shows and sends a change again when the same account signs back in', async () => {
    const milk = await tickedOffline();

    await harness.endSession();
    harness.signIn(USER);
    await harness.open();
    await harness.drain();

    await harness.until(
      view => view.bought.some(line => line.id === milk.id),
      'Milk ticked after signing back in',
    );
    expect(harness.server.line(milk.id)?.isPurchased).toBe(true);
  });

  it("neither shows nor sends one account's changes for another", async () => {
    const milk = await tickedOffline();

    await harness.endSession();
    harness.signIn(OTHER_USER);
    await harness.open();
    await harness.drain();

    expect(harness.view.toBuy.map(line => line.id)).toEqual([milk.id]);
    expect(harness.view.pendingCount).toBe(0);
    expect(harness.server.received(UpdateShoppingListItemDocument)).toBe(0);
  });
});

describe('Signing out discards unsent changes after a warning', () => {
  it('warns how many changes have not synced, and leaves none behind', async () => {
    const [milk, eggs] = harness.server.holds('Milk', 'Eggs');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.toggleItem(milk!.id));
    await harness.act(view => view.toggleItem(eggs!.id));
    const alert = jest.spyOn(alertService, 'alert').mockImplementation();
    alert.mockClear();
    const logout = jest.spyOn(authService, 'logout');
    const client = harness.client;
    const settings = renderHook(() => useConfigurableSettings(), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(ApolloProvider, { client, children }),
    });

    act(() => settings.result.current.logout());

    expect(alert).toHaveBeenCalledWith(
      expect.any(String),
      t('confirmations.logoutWithPending', { count: 2 }),
      expect.anything(),
    );
    const buttons = alert.mock.calls[0]?.[2] as
      | Array<{ style?: string; onPress?: () => void }>
      | undefined;
    const confirm = buttons?.find(button => button.style === 'destructive');
    act(() => confirm?.onPress?.());
    await act(async () => {
      await logout.mock.results[0]?.value;
    });
    settings.unmount();

    expect(queueStore.getMutationsForUser(USER.id)).toEqual([]);
    expect(queueStore.getRefusedCount()).toBe(0);
  });
});
