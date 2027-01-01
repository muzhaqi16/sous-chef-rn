import { gql } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import type { Settled } from '#apollo/utils/settleMutation';
import { unconfirmedCreates } from '#apollo/offline/unconfirmedCreates';
import { BulkRemoveItemsFromShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { errorService } from '#services/errorService';
import { PendingWrites, type LocalWriteSend } from '../pendingWrites';
import type { LocalWriteTable } from '../types';

const SET_QUANTITY = gql`
  mutation SetQuantity($input: SetQuantityInput!) {
    setQuantity(input: $input) {
      id
    }
  }
`;

const CREATE_ROW = gql`
  mutation CreateRow($input: CreateRowInput!) {
    createRow(input: $input) {
      id
      version
    }
  }
`;

/** Its result turns on `row-1`, which its input names nowhere. */
const CLOSE_ROW = gql`
  mutation CloseRow($input: CloseRowInput!) {
    closeRow(input: $input) {
      id
    }
  }
`;

// No replica is open, so each write waits in the queue unshown.
const TABLE: LocalWriteTable = {
  CreateRow: {},
  SetQuantity: {},
  CloseRow: { reads: () => ['row-1'] },
  BulkRemoveItemsFromShoppingList: {},
  RecordPantryStockCheck: {},
};

const seeded = (refusals = {}) =>
  new PendingWrites(makeCache(), TABLE, refusals);

describe('PendingWrites', () => {
  it('holds a write until the server has it', () => {
    const pending = seeded();
    const { id } = pending.begin(SET_QUANTITY, { input: { quantity: 2 } });

    expect(pending.get(id)).toMatchObject({ operationName: 'SetQuantity' });

    pending.confirm(id);

    expect(pending.get(id)).toBeUndefined();
  });

  it('drops the queued writes the queue no longer holds', () => {
    const pending = seeded();
    const first = pending.begin(SET_QUANTITY, { input: { quantity: 2 } });
    const second = pending.begin(SET_QUANTITY, { input: { quantity: 3 } });
    pending.markQueued(first.id);
    pending.markQueued(second.id);

    pending.keepQueued(() => new Set([first.id]));

    expect(pending.get(first.id)).toBeDefined();
    expect(pending.get(second.id)).toBeUndefined();
  });

  it('holds a stored queue’s writes', () => {
    const pending = seeded();

    pending.restore([
      {
        id: 'stored-1',
        operationName: 'SetQuantity',
        document: SET_QUANTITY,
        variables: { input: { quantity: 4 } },
        inputs: {},
      },
    ]);

    expect(pending.get('stored-1')).toBeDefined();
    pending.clear();
    expect(pending.get('stored-1')).toBeUndefined();
  });

  it('settles what a write refused for good holds beyond its rows', () => {
    const refused = jest.fn();
    const pending = seeded({ SetQuantity: refused });
    const { id } = pending.begin(SET_QUANTITY, { input: { quantity: 2 } });

    // Told of the write as it went out, not as it was first shown.
    const sent = {
      variables: { input: { quantity: 2, storeId: 'store-1' } },
      field: 'storeId',
    };
    pending.refuse(id, sent);

    expect(refused).toHaveBeenCalledWith(sent);
    expect(pending.get(id)).toBeUndefined();
  });

  it('reports a refusal hook that throws, and still lets the write go', () => {
    const report = jest
      .spyOn(errorService, 'reportError')
      .mockImplementation(() => undefined);
    const pending = seeded({
      SetQuantity: () => {
        throw new Error('refusal failed');
      },
    });
    const { id } = pending.begin(SET_QUANTITY, { input: { quantity: 2 } });

    pending.refuse(id);

    expect(report).toHaveBeenCalledWith(expect.any(Error), {
      operation: 'Refuse SetQuantity',
    });
    expect(pending.get(id)).toBeUndefined();
    report.mockRestore();
  });

  describe('sending', () => {
    const applied = (data: unknown) => ({ status: 'applied' as const, data });

    /** A send whose answer the test gives, recording what it sent with. */
    const held = (
      pending: PendingWrites,
      document: DocumentNode,
      input: object,
    ) => {
      const sent: LocalWriteSend[] = [];
      let answer: (settled: Settled<unknown>) => void = () => undefined;
      const result = pending.send(document, { input }, send => {
        sent.push(send);
        return new Promise<Settled<unknown>>(resolve => {
          answer = settled => {
            send.update(makeCache(), { data: settled.data });
            resolve(settled);
          };
        });
      });
      return { sent, result, answer: (s: Settled<unknown>) => answer(s) };
    };

    it('sends an edit after its row’s create answers, at the version it returned', async () => {
      const pending = seeded();
      const create = held(pending, CREATE_ROW, { id: 'row-2' });
      await Promise.resolve();
      const edit = held(pending, SET_QUANTITY, {
        id: 'row-2',
        quantity: 3,
        version: 0,
      });
      await Promise.resolve();

      expect(create.sent).toHaveLength(1);
      expect(edit.sent).toHaveLength(0);

      create.answer(
        applied({
          createRow: { __typename: 'ProbeItem', id: 'row-2', version: 1 },
        }),
      );
      await create.result;
      await new Promise(resolve => setImmediate(resolve));

      expect(edit.sent[0]?.variables.input).toMatchObject({ version: 1 });
      edit.answer(applied({ setQuantity: { id: 'row-2', version: 2 } }));
      await edit.result;
    });

    // A detail read keyed on a minted id waits until the server has the row.
    it('claims the row a create mints until it answers', async () => {
      const pending = seeded();
      const create = held(pending, CREATE_ROW, { id: 'row-9' });
      await Promise.resolve();

      expect(unconfirmedCreates.has('row-9')).toBe(true);

      create.answer(
        applied({
          createRow: { __typename: 'ProbeItem', id: 'row-9', version: 1 },
        }),
      );
      await create.result;
      expect(unconfirmedCreates.has('row-9')).toBe(false);
    });

    it('releases the claim, and answers what waits on it, when sending throws', async () => {
      const pending = seeded();
      const create = pending.send(CREATE_ROW, { input: { id: 'row-9' } }, () =>
        Promise.reject(new Error('report failed')),
      );
      const edit = held(pending, SET_QUANTITY, {
        id: 'row-9',
        quantity: 1,
        version: 0,
      });

      await expect(create).rejects.toThrow('report failed');
      expect(unconfirmedCreates.has('row-9')).toBe(false);
      await expect(edit.result).resolves.toMatchObject({ status: 'failed' });
      expect(edit.sent).toHaveLength(0);
    });

    // A clear names rows by id: it waits on their creates, and one refused
    // leaves only that row out.
    it('sends a removal of several rows without a row whose create was refused', async () => {
      const pending = seeded();
      const create = held(pending, CREATE_ROW, { id: 'row-9' });
      await Promise.resolve();
      const clear = held(pending, BulkRemoveItemsFromShoppingListDocument, {
        shoppingListId: 'list-1',
        ids: ['row-1', 'row-9'],
      });
      await Promise.resolve();
      expect(clear.sent).toHaveLength(0);

      create.answer({
        status: 'failed',
        data: undefined,
        failure: {
          code: null,
          field: null,
          fieldPath: null,
          title: '',
          body: '',
        },
      });
      await create.result;
      await new Promise(resolve => setImmediate(resolve));

      const [sent] = clear.sent;
      expect(sent?.variables.input).toMatchObject({ ids: ['row-1'] });
      expect(
        pending.get(sent?.context.pendingWriteId ?? '')?.variables.input,
      ).toMatchObject({ ids: ['row-1'] });
      clear.answer(applied({ bulkRemoveItemsFromShoppingList: {} }));
      await clear.result;
    });

    const failing = (code: string) => ({
      code,
      field: null,
      fieldPath: null,
      title: '',
      body: '',
    });
    it.each([
      [
        'a change to each row refused as its own create was',
        RecordPantryStockCheckDocument,
        {
          pantryId: 'pantry-1',
          entries: ['row-9', 'row-1', 'row-2', 'row-8'].map(pantryItemId => ({
            pantryItemId,
            answer: 'ALL_GONE',
            version: 1,
          })),
        },
        new Map([
          [0, failing('CREATE_OF_9')],
          [2, failing('ITS_OWN')],
          [3, failing('CREATE_OF_8')],
        ]),
      ],
      [
        'a removal of one never made not refused',
        BulkRemoveItemsFromShoppingListDocument,
        { shoppingListId: 'list-1', ids: ['row-9', 'row-1', 'row-2', 'row-8'] },
        new Map([[2, failing('ITS_OWN')]]),
      ],
    ])(
      'says what became of each row of a batch in the place it was made with, %s',
      async (_which, document, input, refusedElements) => {
        const pending = seeded();
        const creates = ['9', '8'].map(row => ({
          ...held(pending, CREATE_ROW, { id: `row-${row}` }),
          failure: failing(`CREATE_OF_${row}`),
        }));
        await Promise.resolve();
        const batch = held(pending, document, input);

        for (const { answer, result, failure } of creates) {
          answer({ status: 'failed', data: undefined, failure });
          await result;
        }
        await new Promise(resolve => setImmediate(resolve));
        batch.answer({
          ...applied({}),
          refusedElements: new Map([[1, failing('ITS_OWN')]]),
        });

        const [refusedElement] = refusedElements.values();
        await expect(batch.result).resolves.toMatchObject({
          refusedElement,
          refusedElements,
        });
      },
    );

    describe('after an answer, before a read brings the row', () => {
      const answeredAtTwo = async (pending: PendingWrites) => {
        const first = held(pending, SET_QUANTITY, {
          id: 'row-1',
          quantity: 2,
          version: 1,
        });
        await Promise.resolve();
        first.answer(applied({ setQuantity: { id: 'row-1', version: 2 } }));
        await first.result;
      };

      it('locks the next write at the version the answer returned', async () => {
        const pending = seeded();
        await answeredAtTwo(pending);

        const next = held(pending, SET_QUANTITY, {
          id: 'row-1',
          quantity: 3,
          version: 1,
        });
        await new Promise(resolve => setImmediate(resolve));

        expect(next.sent[0]?.variables.input).toMatchObject({ version: 2 });
        next.answer(applied({ setQuantity: { id: 'row-1', version: 3 } }));
        await next.result;
      });

      it('locks the entry for the row in a stock check, and leaves the others', async () => {
        const pending = seeded();
        await answeredAtTwo(pending);

        const check = held(pending, RecordPantryStockCheckDocument, {
          pantryId: 'pantry-1',
          entries: [
            { pantryItemId: 'row-1', answer: 'ALL_GONE', version: 1 },
            { pantryItemId: 'row-2', answer: 'ALL_GONE', version: 4 },
          ],
        });
        await new Promise(resolve => setImmediate(resolve));

        expect(check.sent[0]?.variables.input).toMatchObject({
          entries: [
            expect.objectContaining({ pantryItemId: 'row-1', version: 2 }),
            expect.objectContaining({ pantryItemId: 'row-2', version: 4 }),
          ],
        });
        check.answer(applied({ recordPantryStockCheck: { results: [] } }));
        await check.result;
      });

      it('keeps a newer version a read brought since', async () => {
        const pending = seeded();
        await answeredAtTwo(pending);

        const next = held(pending, SET_QUANTITY, {
          id: 'row-1',
          quantity: 3,
          version: 5,
        });
        await new Promise(resolve => setImmediate(resolve));

        expect(next.sent[0]?.variables.input).toMatchObject({ version: 5 });
        next.answer(applied({ setQuantity: { id: 'row-1', version: 6 } }));
        await next.result;
      });
    });

    it.each([
      { how: 'names', first: 'row-1', raised: [] },
      { how: 'raises without naming', first: 'cook-1', raised: ['row-1'] },
    ])('sends a write after an earlier one that $how its row', async row => {
      const pending = seeded();
      jest.spyOn(pending, 'raisedBy').mockReturnValueOnce(row.raised);
      const first = held(pending, SET_QUANTITY, { id: row.first, quantity: 2 });
      const second = held(pending, SET_QUANTITY, { id: 'row-1', quantity: 3 });
      await Promise.resolve();

      expect(second.sent).toHaveLength(0);

      first.answer(applied({ setQuantity: { id: 'row-1' } }));
      await first.result;
      await new Promise(resolve => setImmediate(resolve));

      expect(second.sent).toHaveLength(1);
      second.answer(applied({ setQuantity: { id: 'row-1' } }));
      await second.result;
    });

    it('sends a write after an earlier one on a row it reads, refused or not', async () => {
      const pending = seeded();
      const first = held(pending, CREATE_ROW, { id: 'row-1' });
      const closing = held(pending, CLOSE_ROW, { id: 'parent-1' });
      await Promise.resolve();

      expect(closing.sent).toHaveLength(0);

      first.answer({ status: 'failed', data: undefined });
      await first.result;
      await new Promise(resolve => setImmediate(resolve));

      expect(closing.sent).toHaveLength(1);
      closing.answer(applied({ closeRow: { id: 'parent-1' } }));
      await closing.result;
    });

    it('does not hold a write to another row', async () => {
      const pending = seeded();
      const first = held(pending, SET_QUANTITY, { id: 'row-1', quantity: 2 });
      const other = held(pending, SET_QUANTITY, { id: 'row-2', quantity: 3 });
      await Promise.resolve();
      await Promise.resolve();

      expect(other.sent).toHaveLength(1);
      first.answer(applied({}));
      other.answer(applied({}));
      await Promise.all([first.result, other.result]);
    });

    it('refuses an edit with the create it depends on, and reports one failure', async () => {
      const pending = seeded();
      const create = held(pending, CREATE_ROW, { id: 'row-2' });
      await Promise.resolve();
      const edit = held(pending, SET_QUANTITY, { id: 'row-2', quantity: 3 });
      await Promise.resolve();

      const failed: Settled<unknown> = { status: 'failed', data: undefined };
      create.answer(failed);
      await expect(edit.result).resolves.toEqual(failed);

      expect(edit.sent).toHaveLength(0);
    });

    it('lets go of a write whose settling throws, and of the write behind it', async () => {
      const pending = seeded();
      const throwing = pending.send(
        SET_QUANTITY,
        { input: { id: 'row-1', quantity: 2 } },
        () => Promise.reject(new Error('a failure callback threw')),
      );
      const behind = held(pending, SET_QUANTITY, { id: 'row-1', quantity: 3 });

      await expect(throwing).rejects.toThrow('a failure callback threw');
      await new Promise(resolve => setImmediate(resolve));
      expect(behind.sent).toHaveLength(1);

      behind.answer({ status: 'failed', data: undefined });
      await behind.result;
    });

    it('leaves a queued write pending, for the queue to settle', async () => {
      const pending = seeded();
      const queued = held(pending, SET_QUANTITY, { id: 'row-1', quantity: 5 });
      await Promise.resolve();

      queued.answer({ status: 'queued', data: undefined });
      await queued.result;

      const [sent] = queued.sent;
      const id = sent?.context.pendingWriteId;
      expect(id && pending.get(id)).toMatchObject({
        operationName: 'SetQuantity',
      });
    });
  });

  it('refuses a write no local write is registered for', () => {
    const pending = seeded();
    const unregistered = gql`
      mutation Unregistered {
        unregistered {
          id
        }
      }
    `;

    expect(() => pending.begin(unregistered, {})).toThrow('Unregistered');
  });
});
