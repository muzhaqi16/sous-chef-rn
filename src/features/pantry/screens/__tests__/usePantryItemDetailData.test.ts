import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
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
import { CreatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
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

/** The id the device minted for the stack its first create sent. */
const mintedBy = (server: EdgeServer): string => {
  const [request] = server.requestsFor(CreatePantryItemDocument);
  const input: unknown = request?.input;
  if (
    typeof input !== 'object' ||
    input === null ||
    !('id' in input) ||
    typeof input.id !== 'string'
  ) {
    throw new Error('no create was sent');
  }
  return input.id;
};

/**
 * The person adds Milk to the pantry, then opens the stack `opened()` names:
 * the one held at first, the new one once the test points at it.
 */
const addingThenOpening = (
  server: EdgeServer,
  opened: () => string,
  realLinks = false,
) =>
  renderHookOnDevice(
    () => ({
      intake: usePantryIntake('pantry-1'),
      detail: usePantryItemDetailData(opened()),
    }),
    {
      seed: [anAccount(), pantryHolding()],
      link: server.link,
      realLinks,
    },
  );

const MILK_ADDED = {
  item: { id: 'item-milk' },
  amount: { measured: { quantity: 1 } },
};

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

  it('asks nothing about a stack its create has not reached the server for, and trusts the answer once it has', async () => {
    let shown = 'pi-1';
    const server = holdingNothing().holds(CreatePantryItemDocument);
    server.answersFrom(CreatePantryItemDocument, () => ({
      createPantryItem: {
        __typename: 'CreatePantryItemPayload',
        pantryItem: { id: mintedBy(server) },
      },
    }));
    const { result, rerender } = addingThenOpening(server, () => shown);
    await server.answered(GetPantryItemDocument);

    act(() => {
      void result.current.intake.addItem('Milk', MILK_ADDED);
    });
    await server.receives(CreatePantryItemDocument);
    shown = mintedBy(server);
    rerender(undefined);

    expect(result.current.detail).toMatchObject({
      isUnconfirmed: true,
      itemLoading: false,
      deletedOnServer: false,
    });
    expect(server.requestsFor(GetPantryItemDocument)).toEqual([{ id: 'pi-1' }]);

    await server.release(CreatePantryItemDocument);
    await server.answered(GetPantryItemDocument, 2);

    expect(server.requestsFor(GetPantryItemDocument)).toEqual([
      { id: 'pi-1' },
      { id: shown },
    ]);
    expect(result.current.detail.deletedOnServer).toBe(true);
  });

  it('asks nothing about a stack whose create waits to be sent', async () => {
    let shown = 'pi-1';
    const server = holdingNothing().fails(
      CreatePantryItemDocument,
      new NetworkRequestError('Network request failed'),
    );
    const { result, rerender } = addingThenOpening(server, () => shown, true);
    await server.answered(GetPantryItemDocument);

    await act(async () => {
      await result.current.intake.addItem('Milk', MILK_ADDED);
    });
    shown = mintedBy(server);
    rerender(undefined);

    expect(result.current.detail).toMatchObject({
      isUnconfirmed: true,
      deletedOnServer: false,
    });
    expect(server.requestsFor(GetPantryItemDocument)).toEqual([{ id: 'pi-1' }]);
  });
});
