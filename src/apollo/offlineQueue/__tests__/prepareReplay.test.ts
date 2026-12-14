/**
 * A queued write replays as the canonical mutation it was queued as. What the
 * replay restates is only what the device knows better by then: the unit a
 * vocabulary repair retired, a create that may land on a held stack, and the
 * day totals are counted on.
 */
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
import type { DocumentNode } from 'graphql';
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

const queued = (
  document: DocumentNode,
  variables: QueuedMutation['variables'],
  overrides: Partial<QueuedMutation> = {},
) =>
  makeQueuedMutation({
    ...queuedMutationFor(document),
    variables,
    ...overrides,
  });

const prepare = (
  mutation: QueuedMutation,
  {
    unitsRefreshed = false,
    unitIdForSymbol = jest.fn(async () => undefined),
  }: {
    unitsRefreshed?: boolean;
    unitIdForSymbol?: (symbol: string) => Promise<string | undefined>;
  } = {},
) => prepareReplay(mutation, { unitsRefreshed, unitIdForSymbol });

describe('prepareReplay', () => {
  it('replays an unregistered write exactly as queued', async () => {
    const variables = {
      input: { pantryItemId: 'row-1', delta: 2 },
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
          amount: { measured: { quantity: 1 } },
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
      const mutation = queued(UpdatePantryItemDocument, {
        input: { id: 'row-1', unit: { id: 'unit-1' }, version: 2 },
      });
      holdingUnit('unit-1', 'tbsp');
      mutation.replayInputs = captureReplayInputs(mutation);

      const first = await prepare(mutation);
      // The unit reads otherwise by the retry; the captured symbol stands.
      theReference({ units: [{ id: 'unit-1', symbol: 'Tbsp' }] }).land();
      const retry = await prepare(mutation, { unitsRefreshed: true });

      expect(mutation.replayInputs).toEqual({ 'unit:unit-1': 'tbsp' });
      expect(first.input).toEqual(
        expect.objectContaining({ unit: { id: 'unit-1' } }),
      );
      expect(retry.input).toEqual(
        expect.objectContaining({ unit: { symbol: 'tbsp' } }),
      );
    });

    it('names by its held symbol a single row that captured none', async () => {
      holdingUnit('unit-1', 'tbsp');
      const replayed = await prepare(
        queued(UpdatePantryItemDocument, {
          input: { id: 'row-1', unit: { id: 'unit-1' }, version: 2 },
        }),
      );

      expect(replayed.input).toEqual(
        expect.objectContaining({ unit: { symbol: 'tbsp' } }),
      );
    });

    it('names every line of a batch add by symbol, its id captured or not', async () => {
      const mutation = queued(AddItemToShoppingListDocument, {
        input: {
          shoppingListId: 'list-1',
          items: [
            { id: 'row-1', unit: { id: 'unit-1' } },
            { id: 'row-2', unit: { name: 'handful' } },
          ],
        },
      });
      holdingUnit('unit-1', 'tbsp');
      mutation.replayInputs = captureReplayInputs(mutation);

      const replayed = await prepare(mutation);

      expect(mutation.replayInputs).toEqual({ 'unit:unit-1': 'tbsp' });
      expect(replayed.input).toEqual(
        expect.objectContaining({
          items: [
            { id: 'row-1', unit: { symbol: 'tbsp' } },
            { id: 'row-2', unit: { name: 'handful' } },
          ],
        }),
      );
    });

    it('keeps the id when no symbol is known', async () => {
      const replayed = await prepare(
        queued(UpdatePantryItemDocument, {
          input: { id: 'row-1', unit: { id: 'unit-1' }, version: 2 },
        }),
      );

      expect(replayed.input).toMatchObject({ unit: { id: 'unit-1' } });
    });

    it('re-resolves a flat unit id only after a refusal named it retired', async () => {
      const mutation = queued(UpdatePantryItemQuantityDocument, {
        input: { id: 'row-1', quantity: '2', unitId: 'unit-old' },
      });
      holdingUnit('unit-old', 'tbsp');
      const unitIdForSymbol = jest.fn(async (symbol: string) =>
        symbol === 'tbsp' ? 'unit-new' : undefined,
      );

      const first = await prepare(mutation, { unitIdForSymbol });
      const retry = await prepare(mutation, {
        unitsRefreshed: true,
        unitIdForSymbol,
      });

      expect(first.input).toMatchObject({ unitId: 'unit-old' });
      expect(retry.input).toMatchObject({ unitId: 'unit-new' });
      expect(unitIdForSymbol).toHaveBeenCalledTimes(1);
    });

    it('captures nothing for a write the queue replays without preparing', () => {
      const mutation = queued(AdjustPantryItemQuantityDocument, {
        input: { pantryItemId: 'row-1', unitId: 'unit-1' },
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
            quantity: 1,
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
