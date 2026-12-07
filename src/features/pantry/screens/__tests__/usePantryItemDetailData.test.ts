import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  type PantryItemBatchSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { unconfirmedCreates } from '#apollo/offline/unconfirmedCreates';
import { GetPantryItemDocument } from '../usePantryItemDetailData.generated';
import { usePantryItemDetailData } from '../usePantryItemDetailData';

/** The pantry holding the stack, by `name`, in its `batches`. */
const pantryHolding = (
  name = 'Milk',
  batches: readonly PantryItemBatchSeed[] = [{ id: 'b1' }, { id: 'b2' }],
) =>
  aPantry({
    id: 'pantry-1',
    items: [aPantryItem({ id: 'pi-1', name, batches })],
  });

/** A server that still holds the stack, and answers its usage. */
const holdingIt = () =>
  new EdgeServer().answers(GetPantryItemDocument, {
    pantryItem: { id: 'pi-1' },
  });

/** A server that holds nothing for the stack. */
const holdingNothing = () =>
  new EdgeServer().answers(GetPantryItemDocument, { pantryItem: null });

/** A server that refuses the read top-level with `code`. */
const refusing = (code: string) =>
  new EdgeServer().fails(GetPantryItemDocument, {
    message: 'refused',
    extensions: { code },
  });

const detailOver = (server: EdgeServer, held = true) =>
  renderHookOnDevice(() => usePantryItemDetailData('pi-1'), {
    seed: held ? [pantryHolding()] : [],
    link: server.link,
  });

describe('usePantryItemDetailData', () => {
  it('reads the stack and its batches from the device', async () => {
    const server = holdingIt();
    const { result } = detailOver(server);
    await server.answered(GetPantryItemDocument);

    expect(result.current.item?.name).toBe('Milk');
    expect(result.current.batchTotalCount).toBe(2);
    expect(result.current.deletedOnServer).toBe(false);
  });

  it("follows a batch's own change", async () => {
    const server = holdingIt();
    const { result } = detailOver(server);
    await server.answered(GetPantryItemDocument);

    act(() => {
      seedDevice(
        pantryHolding('Milk', [{ id: 'b1', status: 'WASTED' }, { id: 'b2' }]),
      );
    });
    expect(result.current.batches.map(batch => batch.status)).toEqual([
      'WASTED',
      'ACTIVE',
    ]);
  });

  it("follows the stack's own change", async () => {
    const server = holdingIt();
    const { result } = detailOver(server);
    await server.answered(GetPantryItemDocument);

    act(() => {
      seedDevice(pantryHolding('Oat milk'));
    });
    expect(result.current.item?.name).toBe('Oat milk');
  });
});

describe('usePantryItemDetailData: a stack the server holds nothing for', () => {
  afterEach(() => {
    act(() => {
      unconfirmedCreates.confirm('pi-1');
    });
  });

  it('reads an answered null as removed', async () => {
    const server = holdingNothing();
    const { result } = detailOver(server, false);
    await server.answered(GetPantryItemDocument);

    expect(result.current.deletedOnServer).toBe(true);
    expect(result.current.item).toBeNull();
    expect(result.current.itemError).toBeUndefined();
  });

  it('reads a NOT_FOUND refusal as removed', async () => {
    const server = refusing('NOT_FOUND');
    const { result } = detailOver(server);
    await server.answered(GetPantryItemDocument);

    expect(result.current.deletedOnServer).toBe(true);
  });

  // A pantry the caller may not view refuses its stacks: the stack is there,
  // just not theirs to see, so it is neither removed nor worth retrying.
  it('reads a FORBIDDEN refusal as hidden, not removed, and keeps the stack', async () => {
    const server = refusing('FORBIDDEN');
    const { result } = detailOver(server);
    await server.answered(GetPantryItemDocument);

    expect(result.current.hiddenFromViewer).toBe(true);
    expect(result.current.deletedOnServer).toBe(false);
    expect(result.current.item?.name).toBe('Milk');
  });

  it('keeps the stack when the network fails', async () => {
    const server = holdingIt().fails(
      GetPantryItemDocument,
      new Error('network down'),
    );
    const { result } = detailOver(server);
    await server.answered(GetPantryItemDocument);

    expect(result.current.itemError).toBeDefined();
    expect(result.current.itemLoading).toBe(false);
    expect(result.current.deletedOnServer).toBe(false);
    expect(result.current.item?.name).toBe('Milk');
  });

  it('waits for the read to settle before calling the stack removed', async () => {
    const server = holdingNothing().holds(GetPantryItemDocument);
    const { result } = detailOver(server, false);
    await server.receives(GetPantryItemDocument);

    expect(result.current.itemLoading).toBe(true);
    expect(result.current.deletedOnServer).toBe(false);

    await server.release(GetPantryItemDocument);
    expect(result.current.deletedOnServer).toBe(true);
  });

  it('asks nothing about a create the server has not acknowledged, and trusts the answer once it has', async () => {
    unconfirmedCreates.mark('pi-1');
    const server = holdingNothing();
    const { result } = detailOver(server, false);

    expect(result.current.isUnconfirmed).toBe(true);
    expect(result.current.itemLoading).toBe(false);
    expect(result.current.deletedOnServer).toBe(false);
    expect(server.requestsFor(GetPantryItemDocument)).toEqual([]);

    act(() => {
      unconfirmedCreates.confirm('pi-1');
    });
    await server.answered(GetPantryItemDocument);

    expect(server.requestsFor(GetPantryItemDocument)).toEqual([{ id: 'pi-1' }]);
    expect(result.current.deletedOnServer).toBe(true);
  });

  // A skipped query keeps serving its last answer, so the null is still held
  // when the id is claimed.
  it('does not read a held null as removed while the create is unconfirmed', async () => {
    const server = holdingNothing();
    const { result } = detailOver(server, false);
    await server.answered(GetPantryItemDocument);
    expect(result.current.deletedOnServer).toBe(true);

    act(() => {
      unconfirmedCreates.mark('pi-1');
    });

    expect(result.current.isUnconfirmed).toBe(true);
    expect(result.current.deletedOnServer).toBe(false);
  });
});
