import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { holds, saidRecorded } from '#/test-utils/stockMessages';
import {
  usePantryItemBatches,
  usePantryItemsIn,
} from '#entities/pantryItem/pantryItemData';
import {
  CreatePantryItemDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { todayKey } from '#utils/dateUtils';
import { usePantryIntake } from '../usePantryIntake';

const t = translateIn('pantry');

type Input = Parameters<ReturnType<typeof usePantryIntake>['addItem']>[1];
type Options = Parameters<ReturnType<typeof usePantryIntake>['addItem']>[2];

const PANTRY_ID = 'p-1';
const MILK: Input = {
  item: { id: 'item-milk' },
  amount: { measured: { quantity: 1 } },
};

/** The input of the create the server received, `nth` from 1. */
const sentInput = (server: EdgeServer, nth = 1): Record<string, unknown> => {
  const input = server.requestsFor(CreatePantryItemDocument)[nth - 1]?.input;
  return typeof input === 'object' && input !== null ? { ...input } : {};
};

const sentId = (server: EdgeServer, nth = 1) => {
  const { id } = sentInput(server, nth);
  return typeof id === 'string' ? id : '';
};

/** The server: it answers with the add's own stack, unless it `joined` one, of three cans. */
const answering = ({
  joined,
  matchedItem,
}: { joined?: string; matchedItem?: string } = {}) =>
  new EdgeServer().answersFrom(CreatePantryItemDocument, variables => {
    const { input } = variables;
    const id =
      typeof input === 'object' &&
      input !== null &&
      'id' in input &&
      typeof input.id === 'string'
        ? input.id
        : '';
    return {
      createPantryItem: {
        __typename: 'CreatePantryItemPayload',
        pantryItem: {
          id: joined ?? id,
          version: 1,
          pantryId: PANTRY_ID,
          ...(joined && {
            itemName: 'Milk',
            ...holds(3, 'unit-can'),
            item: { id: 'item-milk', shelfLifeDays: null },
            batchesConnection: {
              edges: [
                {
                  node: {
                    id: 'bought-now',
                    pantryItemId: joined,
                    quantity: { value: 2 },
                    status: 'ACTIVE',
                    version: 1,
                  },
                },
              ],
            },
          }),
          ...(matchedItem
            ? { itemId: matchedItem, item: { id: matchedItem, version: 1 } }
            : {}),
        },
      },
    };
  });

/** A server that has not answered yet. */
const holding = (over: { matchedItem?: string } = {}) =>
  answering(over).holds(CreatePantryItemDocument);

const refusing = (field: string) =>
  new EdgeServer().answers(CreatePantryItemDocument, {
    createPantryItem: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      message: 'The server’s own words',
      issues: [{ path: field }],
    },
  });

/** The intake beside the stacks the pantry shows, over a pantry holding `items`. */
function renderIntake(
  server: EdgeServer,
  {
    items = [],
    pantryId = PANTRY_ID,
  }: { items?: readonly PantryItemSeed[]; pantryId?: string | null } = {},
) {
  const { result } = renderHookOnDevice(
    () => {
      const shown = usePantryItemsIn(PANTRY_ID) ?? [];
      const [added] = shown.filter(({ id }) => id !== 'pi-1');
      return {
        intake: usePantryIntake(pantryId ?? undefined),
        shown,
        added,
        /** The purchases of the stack held before the add. */
        purchases: usePantryItemBatches('pi-1'),
        unconfirmed: useIsCreateUnconfirmed(added?.id),
      };
    },
    {
      seed: [
        anAccount(),
        aPantry({ id: PANTRY_ID, items }),
        // The units the adds are stated in.
        theReference({
          units: ['bag', 'case', 'can'].map(symbol => ({
            id: `unit-${symbol}`,
            symbol,
            type: 'COUNT',
          })),
        }),
      ],
      link: server.link,
    },
  );
  /** Adds and waits for the outcome, as a caller does. */
  const add = async (name: string, input: Input, options?: Options) => {
    let outcome:
      | Awaited<ReturnType<typeof result.current.intake.addItem>>
      | undefined;
    await act(async () => {
      outcome = await result.current.intake.addItem(name, input, options);
    });
    return outcome;
  };
  /** Starts an add the server holds; the returned call releases it. */
  const start = async (name: string, input: Input, options?: Options) => {
    let added: Promise<unknown> = Promise.resolve();
    act(() => {
      added = result.current.intake.addItem(name, input, options);
    });
    await server.receives(CreatePantryItemDocument);
    return async () => {
      await server.release(CreatePantryItemDocument);
      await act(async () => {
        await added;
      });
    };
  };
  /** The stack the add shows: the one the pantry did not hold. */
  const added = () => {
    const { added: stack } = result.current;
    if (!stack) throw new Error('the add shows no stack');
    return stack;
  };
  return { result, add, start, added };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('an add', () => {
  it('is sent forced, for the day it was made, under the id its stack shows', async () => {
    const server = holding();
    const { start, added } = renderIntake(server);

    await start('Milk', MILK);

    expect(sentInput(server)).toMatchObject({
      id: added().id,
      pantryId: PANTRY_ID,
      shouldForceAdd: true,
      today: todayKey(),
    });
  });

  it('is unconfirmed until the server has it', async () => {
    const server = holding();
    const { result, start } = renderIntake(server);

    const settle = await start('Milk', MILK);
    expect(result.current.unconfirmed).toBe(true);

    await settle();
    expect(result.current.unconfirmed).toBe(false);
  });

  it('shows its stack with what the caller knows beyond the input, and says so', async () => {
    const { start, added } = renderIntake(holding());

    await start(
      'Oats',
      { item: { variation: 'esm-1' }, amount: { measured: { quantity: 1 } } },
      {
        local: {
          itemId: 'item-oats',
          unitId: 'unit-bag',
          acquisitionMethod: 'BARCODE_SCAN',
        },
      },
    );

    expect(added()).toMatchObject({
      name: 'Oats',
      itemId: 'item-oats',
      unit: { id: 'unit-bag' },
    });
    expect(saidRecorded()).toEqual([
      "Oats: 1 bag | Added to your pantry · We'll estimate its date",
    ]);
  });

  it('shows what a package holds as a count until the server answers', async () => {
    const { start, added } = renderIntake(holding());

    await start('Diet Coke Mini', {
      item: { id: 'item-soda' },
      amount: { packages: { count: 1, unitId: 'unit-case' } },
      measurementProfile: {
        portionUnitId: 'unit-can',
        portionsPerTrackingUnit: 10,
      },
    });

    expect(added()).toMatchObject({
      portionUnitId: 'unit-can',
      remainingPortions: 10,
    });
  });

  it('is refused, sending nothing, with no pantry', async () => {
    const server = answering();
    const { add } = renderIntake(server, { pantryId: null });

    expect(await add('Milk', MILK)).toEqual({
      status: 'rejected',
      reason: t('errors.addItemFailedRetry'),
    });
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });
});

describe('a typed item', () => {
  const PEPPER: Input = {
    item: { inline: { name: 'Cubanelle pepper', brand: 'Farm' } },
    amount: { measured: { quantity: 1 } },
  };

  it('is sent under an id of its own, which the stack names at once', async () => {
    const server = holding();
    const { start, added } = renderIntake(server);

    await start('Cubanelle pepper', PEPPER);

    const { itemId } = added();
    expect(itemId).toEqual(expect.any(String));
    expect(sentInput(server)).toMatchObject({
      item: {
        inline: { id: itemId, name: 'Cubanelle pepper', brandName: 'Farm' },
      },
    });
  });

  it('keeps an item id the caller already minted', async () => {
    const server = answering();
    const { add } = renderIntake(server);

    await add('Mayonnaise', {
      item: { inline: { id: 'item-receipt', name: 'Mayonnaise' } },
      amount: { measured: { quantity: 1 } },
    });

    expect(sentInput(server)).toMatchObject({
      item: { inline: { id: 'item-receipt' } },
    });
  });

  it('shows the item the server matched it to', async () => {
    const { start, added } = renderIntake(
      holding({ matchedItem: 'item-held' }),
    );
    const settle = await start('Cubanelle pepper', PEPPER);

    await settle();

    expect(added().itemId).toBe('item-held');
  });
});

describe('the server’s answer', () => {
  it('drops the stack when it joins the add to a stack the pantry holds, which lists the purchase', async () => {
    const { add, result } = renderIntake(answering({ joined: 'pi-1' }), {
      items: [aPantryItem({ id: 'pi-1', item: { id: 'item-milk' } })],
    });
    const twoBags = { quantity: 2, unitId: 'unit-bag' };

    expect(
      await add('Milk', { ...MILK, amount: { measured: twoBags } }),
    ).toEqual({ status: 'added' });

    expect(result.current.shown.map(({ id }) => id)).toEqual(['pi-1']);
    expect(result.current.purchases).toMatchObject([
      { id: 'bought-now', quantity: 2 },
    ]);
    expect(saidRecorded()).toEqual([
      'Milk: 3 cans | Added 2 bags to what you had',
    ]);
  });

  it('keeps the stack under its own id when it stands the add apart', async () => {
    const server = answering();
    const { add, result } = renderIntake(server, {
      items: [aPantryItem({ id: 'pi-1' })],
    });

    expect(await add('Milk', MILK)).toEqual({ status: 'added' });

    expect(result.current.shown.map(({ id }) => id)).toContain(sentId(server));
  });

  // The server's create takes a minimum without its alert.
  it.each([
    { on: 'a new stack', joined: undefined },
    { on: 'the stack it joins', joined: 'pi-1' },
  ])('sets the levels given, with their alert, on $on', async ({ joined }) => {
    const server = answering({ joined });
    const { add } = renderIntake(server, {
      items: [aPantryItem({ id: 'pi-1', item: { id: 'item-milk' } })],
    });

    await add('Milk', {
      ...MILK,
      amount: { measured: { quantity: 2, unitId: 'unit-can' } },
      thresholds: { minQuantity: 1 },
    });

    expect(server.requestsFor(UpdatePantryItemDocument)).toEqual([
      {
        input: {
          id: joined ?? sentId(server),
          version: 1,
          thresholds: { minQuantity: { value: 1, unit: { id: 'unit-can' } } },
          isLowStockAlertEnabled: true,
        },
      },
    ]);
  });
});

describe('a refusal', () => {
  // The server's `message` is English only.
  it('is reported by the field it names, in the app’s words, and told to no one', async () => {
    const { add } = renderIntake(refusing('quantity'));

    expect(await add('Milk', MILK)).toEqual({
      status: 'rejected',
      reason: t('errors.field.quantity'),
      field: 'quantity',
    });
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('is told to the user when the caller asks', async () => {
    const { add } = renderIntake(refusing('quantity'));

    await add('Milk', MILK, { present: 'alert' });

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.field.quantity'),
    );
  });

  it('reads the caller’s copy when the app has no words for its field', async () => {
    const { add } = renderIntake(refusing('shelfLife'));

    expect(
      await add('Milk', MILK, { fallback: t('errors.addItemFailed') }),
    ).toMatchObject({ reason: t('errors.addItemFailed') });
  });
});

it('names the unit the pantry holds an item in, and none for one it does not', () => {
  const { result } = renderIntake(answering(), {
    items: [aPantryItem({ id: 'bananas' })],
  });

  expect(result.current.intake.heldUnitOf('item-bananas')).toMatchObject({
    id: 'unit-pc',
    type: 'COUNT',
  });
  expect(result.current.intake.heldUnitOf('item-milk')).toBeNull();
});
