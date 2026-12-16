/**
 * A queued write replays as the canonical mutation it was queued as. What the
 * replay restates is only what the device knows better by then: the unit a
 * vocabulary repair retired, a create that may land on a held stack, and the
 * day totals are counted on.
 */
import type { TypedDocumentNode } from '@apollo/client';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import {
  AdjustPantryItemQuantityDocument,
  CreatePantryItemDocument,
  UpdatePantryItemDocument,
  UpdatePantryItemQuantityDocument,
} from '#features/pantry/graphql/pantry.generated';
import {
  AddItemToShoppingListDocument,
  MoveShoppingItemToPantryDocument,
  RemoveItemFromShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { todayKey } from '#utils/dateUtils';
import type { QueuedMutation } from '#apollo/offlineQueue/types';
import {
  captureReplayInputs,
  hasReplayPreparation,
  prepareReplay,
} from '#apollo/offlineQueue/prepareReplay';
import { theReference } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';

/** The device holds the reference data, `id` among its units as `symbol`. */
const holdingUnit = (id: string, symbol: string) => {
  seedDevice(theReference({ units: [{ id, symbol }] }));
};

/** A write queued as its document takes it: its variables are the API's. */
const queued = <TVariables extends QueuedMutation['variables']>(
  document: TypedDocumentNode<unknown, TVariables>,
  variables: TVariables,
) =>
  makeQueuedMutation({
    ...queuedMutationFor(document),
    variables,
  });

const prepare = (
  mutation: QueuedMutation,
  { unitsRefreshed = false }: { unitsRefreshed?: boolean } = {},
) => prepareReplay(mutation, { unitsRefreshed });

describe('prepareReplay', () => {
  it('replays an unregistered write exactly as queued', async () => {
    const variables = {
      input: {
        id: 'row-1',
        quantity: { value: 2, unit: { id: 'unit-1' } },
        reason: 'counted',
        version: 2,
      },
    };

    await expect(
      prepare(queued(AdjustPantryItemQuantityDocument, variables)),
    ).resolves.toEqual(variables);
    expect(
      hasReplayPreparation(operationNameOf(AdjustPantryItemQuantityDocument)),
    ).toBe(false);
  });

  it('reads back on the day the replay runs, not the day it was queued', async () => {
    const replayed = await prepare(
      queued(RecordPantryStockCheckDocument, {
        input: { pantryId: 'pantry-1', entries: [] },
        today: '2026-01-01',
      }),
    );

    expect(replayed.today).toBe(todayKey());
  });

  it('keeps the day a move was made on its input, so its expiry counts from then', async () => {
    const replayed = await prepare(
      queued(MoveShoppingItemToPantryDocument, {
        input: {
          id: 'line-1',
          pantryId: 'pantry-1',
          stockAmount: { measured: { value: 1, unit: { symbol: 'pc' } } },
          today: '2026-01-01',
        },
      }),
    );

    expect(replayed.input).toMatchObject({ today: '2026-01-01' });
  });

  it('adds no day to a document that declares none', async () => {
    const replayed = await prepare(
      queued(RemoveItemFromShoppingListDocument, { input: { id: 'row-1' } }),
    );

    expect(replayed).not.toHaveProperty('today');
  });

  describe('units', () => {
    it('names a single row’s unit by its id until a refusal names the id retired', async () => {
      const mutation = queued(UpdatePantryItemQuantityDocument, {
        input: {
          id: 'row-1',
          quantity: { value: '2', unit: { id: 'unit-1' } },
          version: 2,
        },
      });
      holdingUnit('unit-1', 'tbsp');
      mutation.replayInputs = captureReplayInputs(mutation);

      const first = await prepare(mutation);
      // The unit reads otherwise by the retry; the captured symbol stands.
      theReference({ units: [{ id: 'unit-1', symbol: 'Tbsp' }] }).land();
      const retry = await prepare(mutation, { unitsRefreshed: true });

      expect(mutation.replayInputs).toEqual({ 'unit:unit-1': 'tbsp' });
      expect(first.input).toMatchObject({
        quantity: { value: '2', unit: { id: 'unit-1' } },
      });
      expect(retry.input).toEqual({
        id: 'row-1',
        quantity: { value: '2', unit: { symbol: 'tbsp' } },
        version: 2,
      });
    });

    it('names by its held symbol a single row that captured none', async () => {
      holdingUnit('unit-1', 'tbsp');
      const replayed = await prepare(
        queued(UpdatePantryItemQuantityDocument, {
          input: {
            id: 'row-1',
            quantity: { value: 2, unit: { id: 'unit-1' } },
            version: 2,
          },
        }),
      );

      expect(replayed.input).toMatchObject({
        quantity: { unit: { symbol: 'tbsp' } },
      });
    });

    it('names every unit of a batch add by symbol, its id captured or not', async () => {
      const mutation = queued(AddItemToShoppingListDocument, {
        input: {
          shoppingListId: 'list-1',
          items: [
            {
              id: 'row-1',
              item: { itemId: 'item-1' },
              quantity: { value: 2, unit: { id: 'unit-1' } },
              pricing: {
                unitPrice: {
                  money: { amount: '3.00', currencyCode: 'USD' },
                  per: { value: 1, unit: { id: 'unit-1' } },
                },
              },
            },
            {
              id: 'row-2',
              item: { itemId: 'item-2' },
              quantity: { value: 1, unit: { symbol: 'pc' } },
            },
          ],
        },
      });
      holdingUnit('unit-1', 'tbsp');
      mutation.replayInputs = captureReplayInputs(mutation);

      const replayed = await prepare(mutation);

      expect(mutation.replayInputs).toEqual({ 'unit:unit-1': 'tbsp' });
      expect(replayed.input).toEqual({
        shoppingListId: 'list-1',
        items: [
          {
            id: 'row-1',
            item: { itemId: 'item-1' },
            quantity: { value: 2, unit: { symbol: 'tbsp' } },
            pricing: {
              unitPrice: {
                money: { amount: '3.00', currencyCode: 'USD' },
                per: { value: 1, unit: { symbol: 'tbsp' } },
              },
            },
          },
          {
            id: 'row-2',
            item: { itemId: 'item-2' },
            quantity: { value: 1, unit: { symbol: 'pc' } },
          },
        ],
      });
    });

    it('keeps the id when no symbol is known', async () => {
      const replayed = await prepare(
        queued(UpdatePantryItemQuantityDocument, {
          input: {
            id: 'row-1',
            quantity: { value: 2, unit: { id: 'unit-1' } },
            version: 2,
          },
        }),
        { unitsRefreshed: true },
      );

      expect(replayed.input).toMatchObject({
        quantity: { unit: { id: 'unit-1' } },
      });
    });

    it('captures nothing for a write the queue replays without preparing', () => {
      const mutation = queued(AdjustPantryItemQuantityDocument, {
        input: {
          id: 'row-1',
          quantity: { value: 2, unit: { id: 'unit-1' } },
          reason: 'counted',
          version: 2,
        },
      });

      holdingUnit('unit-1', 'tbsp');

      expect(captureReplayInputs(mutation)).toBeUndefined();
    });
  });

  describe('a pantry create', () => {
    it('lands on a stack another member added meanwhile', async () => {
      const replayed = await prepare(
        queued(CreatePantryItemDocument, {
          input: {
            id: 'row-1',
            pantryId: 'pantry-1',
            item: { inline: { name: 'Milk' } },
            stockAmount: { packages: { count: 1 } },
          },
        }),
      );

      expect(replayed.input).toMatchObject({
        id: 'row-1',
        shouldForceAdd: true,
      });
    });

    it('leaves an update to the stack it names', async () => {
      const replayed = await prepare(
        queued(UpdatePantryItemDocument, {
          input: { id: 'row-1', itemName: 'Oat milk', version: 2 },
        }),
      );

      expect(replayed.input).not.toHaveProperty('shouldForceAdd');
    });
  });
});
