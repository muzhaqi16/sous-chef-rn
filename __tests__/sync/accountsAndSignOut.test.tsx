import { act } from '@testing-library/react-native';
import {
  OTHER_USER,
  ListSyncHarness,
  USER,
} from '#/test-utils/listSyncHarness';
import { addPackage } from '#features/pantry/domain/scanList';
import { changeScanList } from '#features/pantry/store/scanListStore';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useConfigurableSettings } from '#features/profile/screens/useConfigurableSettings';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { authService } from '#services/authService';

/**
 * `sync/offline-writes`: unsent changes belong to their account. A session end
 * keeps them for that account's next sign-in, and a sign-out discards them
 * after saying how many there are.
 */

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
  it('warns how many changes have not synced and packages are not saved, and leaves none for the next sign-in', async () => {
    const [milk, eggs] = harness.server.holds('Milk', 'Eggs');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.toggleItem(milk!.id));
    await harness.act(view => view.toggleItem(eggs!.id));
    act(() => {
      changeScanList('pantry-1', list =>
        addPackage(list, { value: '051500255162', format: 'ean-13' }, 'row-1'),
      );
    });
    const alert = jest.spyOn(alertService, 'alert').mockImplementation();
    alert.mockClear();
    const logout = jest.spyOn(authService, 'logout');
    const settings = harness.renderBeside(() => useConfigurableSettings());

    act(() => settings.result.current.logout());

    expect(alert).toHaveBeenCalledWith(
      expect.any(String),
      [
        t('confirmations.logoutWithPending', { count: 2 }),
        t('confirmations.logoutWithScans', { count: 1 }),
      ].join('\n\n'),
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

    harness.signIn(USER);
    await harness.open();
    await harness.drain();
    expect(harness.view.bought).toEqual([]);
    expect(harness.view.pendingCount).toBe(0);
    expect(harness.view.notSaved.changes).toEqual([]);
    expect(harness.server.received(UpdateShoppingListItemDocument)).toBe(0);
  });
});
