import { act } from '@testing-library/react-native';
import {
  landListSeed,
  recordMock,
  renderHookWithApollo,
  type MockFor,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { GetPantryItemDocument } from '../usePantryItemDetailData.generated';
import {
  BatchStatus,
  ErrorCode,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { unconfirmedCreates } from '#apollo/offline/unconfirmedCreates';
import { usePantryItemDetailData } from '../usePantryItemDetailData';

const batch = (id: string, status: BatchStatus) => ({
  __typename: 'PantryItemBatch',
  id,
  pantryItemId: 'pi-1',
  status,
});

/** The stack and its two batches held as rows, its verdicts read online. */
async function loadItem() {
  landListSeed([
    { __typename: 'PantryItem', id: 'pi-1', itemName: 'Milk' },
    batch('b1', BatchStatus.Active),
    batch('b2', BatchStatus.Active),
  ]);
  const item = recordMock(GetPantryItemDocument, {
    data: {
      pantryItem: { __typename: 'PantryItem', id: 'pi-1', itemName: 'Milk' },
    },
  });
  const rendered = renderHookWithApollo(() => usePantryItemDetailData('pi-1'), {
    operationMocks: [item.mock],
  });
  await drainTimers();
  expect(rendered.result.current.item?.itemName).toBe('Milk');
  expect(rendered.result.current.batches).toHaveLength(2);
  return rendered;
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('usePantryItemDetailData', () => {
  holdListsInReplica();

  it("follows a batch's own change", async () => {
    const { result } = await loadItem();

    act(() => {
      landListSeed(batch('b1', BatchStatus.Wasted));
    });
    expect(result.current.batches.map(b => b.status)).toEqual([
      BatchStatus.Wasted,
      BatchStatus.Active,
    ]);
    expect(result.current.batchTotalCount).toBe(2);
  });

  it("follows the item's own change", async () => {
    const { result } = await loadItem();

    act(() => {
      landListSeed({
        __typename: 'PantryItem',
        id: 'pi-1',
        itemName: 'Oat milk',
      });
    });
    expect(result.current.item?.itemName).toBe('Oat milk');
  });
});

describe('usePantryItemDetailData: an item the server holds nothing for', () => {
  const noSuchItem = (held = false) =>
    recordMock(GetPantryItemDocument, { data: { pantryItem: null }, held });

  /** The read refused top-level, with no data. */
  const refusedWith = (
    code: string,
  ): MockFor<typeof GetPantryItemDocument> => ({
    request: { query: GetPantryItemDocument, variables: { id: 'pi-1' } },
    result: {
      data: null,
      errors: [{ message: 'refused', extensions: { code } }],
    },
  });

  const renderDetail = (item: MockedResponse) =>
    renderHookWithApollo(() => usePantryItemDetailData('pi-1'), {
      operationMocks: [item],
    });

  afterEach(() => {
    act(() => {
      unconfirmedCreates.confirm('pi-1');
    });
  });

  it('reads an answered null as removed', async () => {
    const { result } = renderDetail(noSuchItem().mock);

    await drainTimers();
    expect(result.current.deletedOnServer).toBe(true);
    expect(result.current.item).toBeNull();
    expect(result.current.itemError).toBeUndefined();
  });

  it('reads a NOT_FOUND refusal as removed', async () => {
    const { result } = renderDetail(refusedWith(TopLevelErrorCode.NotFound));

    await drainTimers();
    expect(result.current.deletedOnServer).toBe(true);
  });

  // A pantry the caller may not view refuses its stacks: the item is there,
  // just not theirs to see, so it is neither removed nor worth retrying.
  it('reads a FORBIDDEN refusal as hidden, not removed', async () => {
    const { result } = renderDetail(refusedWith(ErrorCode.Forbidden));

    await drainTimers();
    expect(result.current.hiddenFromViewer).toBe(true);
    expect(result.current.deletedOnServer).toBe(false);
  });

  it('waits for the read to settle before calling the item removed', async () => {
    const item = noSuchItem(true);
    const { result } = renderDetail(item.mock);

    expect(result.current.itemLoading).toBe(true);
    expect(result.current.deletedOnServer).toBe(false);

    await drained(() => item.release());
    expect(result.current.deletedOnServer).toBe(true);
  });

  it.each<[string, MockedResponse]>([
    [
      'the network fails',
      recordMock(GetPantryItemDocument, { error: new Error('network down') })
        .mock,
    ],
    ['access is refused', refusedWith(ErrorCode.Forbidden)],
  ])('keeps the item when %s', async (_label, item) => {
    const { result } = renderDetail(item);

    await drainTimers();
    expect(result.current.itemError).toBeDefined();
    expect(result.current.itemLoading).toBe(false);
    expect(result.current.deletedOnServer).toBe(false);
  });

  it('asks nothing about a create the server has not acknowledged, and trusts the answer once it has', async () => {
    unconfirmedCreates.mark('pi-1');
    const item = noSuchItem();
    const { result } = renderDetail(item.mock);

    expect(result.current.isUnconfirmed).toBe(true);
    expect(result.current.itemLoading).toBe(false);
    expect(result.current.deletedOnServer).toBe(false);
    expect(item.fired).toHaveLength(0);

    act(() => {
      unconfirmedCreates.confirm('pi-1');
    });

    await drainTimers();
    expect(item.fired).toEqual([{ id: 'pi-1' }]);
    await drainTimers();
    expect(result.current.deletedOnServer).toBe(true);
  });

  // A skipped query keeps serving its last answer, so the null is still held
  // when the id is claimed.
  it('does not read a held null as removed while the create is unconfirmed', async () => {
    const { result } = renderDetail(noSuchItem().mock);
    await drainTimers();
    expect(result.current.deletedOnServer).toBe(true);

    act(() => {
      unconfirmedCreates.mark('pi-1');
    });

    await drainTimers();
    expect(result.current.isUnconfirmed).toBe(true);
    expect(result.current.deletedOnServer).toBe(false);
  });
});
