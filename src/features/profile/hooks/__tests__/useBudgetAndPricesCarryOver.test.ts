import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { useStore } from '#store';
import { useBudgetAndPricesCarryOver } from '../useBudgetAndPricesCarryOver';

/** The account answering `server`, on a device whose own switch says `device`. */
const run = async ({
  server,
  device,
}: {
  server: boolean | null;
  device: boolean;
}) => {
  useStore.setState({
    userPreferences: {
      'user-1': { showShoppingListImages: true, budgetAndPrices: device },
    },
  });
  const edge = new EdgeServer();
  renderHookOnDevice(() => useBudgetAndPricesCarryOver(), {
    seed: [anAccount({ id: 'user-1', pricesOn: server })],
    link: edge.link,
  });
  await drainTimers();
  return edge.requestsFor(UpdateUserPreferencesDocument);
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  useStore.setState({ userPreferences: {} });
});

describe('useBudgetAndPricesCarryOver', () => {
  it("carries the device's on to an account with no answer, once", async () => {
    expect(await run({ server: null, device: true })).toEqual([
      { input: { shopping: { budgetAndPrices: true } } },
    ]);
  });

  // The device wrote `false` as a default on any preference change.
  it("never carries the device's off", async () => {
    expect(await run({ server: null, device: false })).toEqual([]);
  });

  it('leaves an answered account alone', async () => {
    expect(await run({ server: false, device: true })).toEqual([]);
  });
});
