import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { usePricePrompt } from '../usePricePrompt';
import { PricePromptReadinessDocument } from '../usePricePrompt.generated';

/** The signed-in person working in `list-1`; the server says whether its prices are enough. */
const given = ({
  account = [anAccount({ id: 'user-1', pricesOn: null })],
  readiness = { hasEnoughData: true },
  pricesOffered = true,
}: {
  account?: Seed[];
  readiness?: { hasEnoughData: boolean } | null;
  pricesOffered?: boolean;
} = {}) => {
  useStore.setState({ selectedShoppingListId: 'list-1' });
  const server = new EdgeServer()
    .answers(PricePromptReadinessDocument, {
      shoppingList: { id: 'list-1', priceReadiness: readiness },
    })
    .answers(UpdateUserPreferencesDocument, { updateSettings: null });
  const rendered = renderHookOnDevice(() => usePricePrompt(), {
    seed: account,
    link: server.link,
    buildFlags: { budgetAndPrices: pricesOffered },
  });
  return { server, rendered };
};

/** As `given`, once the server has answered whether the prices are enough. */
const givenRead = async (setup?: Parameters<typeof given>[0]) => {
  const prompt = given(setup);
  await prompt.server.answered(PricePromptReadinessDocument);
  return prompt;
};

const asked = () => jest.mocked(alertService.alert).mock.calls;
const press = (label: string) => {
  const [, , buttons] = asked()[0] ?? [];
  const button = buttons?.find(b => b.text === label);
  act(() => button?.onPress?.());
};

beforeEach(() => {
  jest.mocked(alertService.alert).mockClear();
});

describe('usePricePrompt', () => {
  it('asks once price data is enough and the account never answered', async () => {
    await givenRead();

    expect(asked()).toHaveLength(1);
    expect(asked()[0]?.[0]).toBe('Show prices and savings?');
  });

  it('asks once, however often the list is read again', async () => {
    const { rendered } = await givenRead();
    rendered.rerender({});

    expect(asked()).toHaveLength(1);
  });

  it('does not ask before price data is enough', async () => {
    await givenRead({ readiness: { hasEnoughData: false } });

    expect(asked()).toHaveLength(0);
  });

  // "Not now" is final, on this device or another; so is a hand switch. And
  // readiness costs the API about ten reads, so it is not asked for in vain.
  it.each([false, true])(
    'never asks an account that answered %s, nor reads readiness',
    pricesOn => {
      const { server } = given({
        account: [anAccount({ id: 'user-1', pricesOn })],
      });

      expect(asked()).toHaveLength(0);
      expect(server.requestsFor(PricePromptReadinessDocument)).toEqual([]);
    },
  );

  it('never asks a share-code reader, who has no readiness', async () => {
    await givenRead({ readiness: null });

    expect(asked()).toHaveLength(0);
  });

  // The mirror's null is a default until the account's answer is read.
  it('waits for the account settings before asking', () => {
    const { server } = given({
      account: [anAccount({ id: 'user-1', settings: null })],
    });

    expect(asked()).toHaveLength(0);
    expect(server.requestsFor(PricePromptReadinessDocument)).toEqual([]);
  });

  it('does nothing where the build withholds prices', () => {
    const { server } = given({ pricesOffered: false });

    expect(asked()).toHaveLength(0);
    expect(server.requestsFor(PricePromptReadinessDocument)).toEqual([]);
  });

  it.each([
    ['Show prices', true],
    ['Not now', false],
  ])('answers "%s" for good', async (label, pricesOn) => {
    const { server } = await givenRead();

    press(label);

    expect(useStore.getState().isBudgetAndPricesEnabled).toBe(pricesOn);
    await server.answered(UpdateUserPreferencesDocument);
    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      { input: { shopping: { isBudgetAndPricesEnabled: pricesOn } } },
    ]);
  });
});
