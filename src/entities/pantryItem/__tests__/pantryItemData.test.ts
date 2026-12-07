import { renderHook } from '@testing-library/react-native';
import { landListSeed } from '#/test-utils/apolloMockProvider';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
} from '#/test-utils/builders/pantry';
import { seedDevice } from '#/test-utils/builders/seed';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  usePantryItem,
  usePantryItemBatch,
  usePantryItemBatches,
  usePantryItems,
  usePantryItemsIn,
} from '../pantryItemData';

/** Rice with its batches, and beans with theirs, in one pantry. */
const pantryWith = (
  rice: readonly PantryItemBatchSeed[],
  beans: readonly PantryItemBatchSeed[],
) =>
  aPantry({
    id: 'p1',
    items: [
      aPantryItem({ id: 'rice', batches: rice }),
      aPantryItem({ id: 'beans', batches: beans }),
    ],
  });

/** Rice and beans in pantry p1, oats in p2; the beans `beans` in number. */
const twoPantries = () => [
  aPantry({
    id: 'p1',
    items: [
      aPantryItem({ id: 'rice', item: { id: 'item-grain' } }),
      aPantryItem({ id: 'beans' }),
    ],
  }),
  aPantry({ id: 'p2', items: [aPantryItem({ id: 'oats' })] }),
];

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('pantry item data', () => {
  it('reads an item and its batch the device holds, in the app’s terms', () => {
    seedDevice(
      aPantry({
        id: 'p1',
        items: [
          aPantryItem({
            id: 'i1',
            name: 'Rice',
            quantity: 2,
            batches: [aPantryItemBatch({ id: 'b1', isOpened: true })],
          }),
        ],
      }),
    );

    const item = renderHook(() => usePantryItem('i1')).result.current;
    const batch = renderHook(() => usePantryItemBatch('b1')).result.current;

    expect(item).toMatchObject({ id: 'i1', name: 'Rice', quantity: 2 });
    expect(batch).toMatchObject({
      id: 'b1',
      pantryItemId: 'i1',
      isOpened: true,
      status: 'ACTIVE',
    });
    // The lock a write sends stays with the data layer.
    expect(item).not.toHaveProperty('version');
    expect(batch).not.toHaveProperty('version');
  });

  it('reads what a stack shows of itself', () => {
    const image = {
      entryImage: {
        url: 'https://example.com/ours.jpg',
        source: 'HOUSEHOLD',
      },
      renditions: [
        { kind: 'THUMBNAIL', url: 'https://cdn.example.com/thumb.jpg' },
      ],
      originalUrl: 'https://cdn.example.com/original.jpg',
    } as const;
    seedDevice(
      aPantry({
        id: 'p1',
        items: [
          aPantryItem({
            id: 'i1',
            quantity: 4,
            heldQuantity: 3,
            isLowStock: true,
            expiresOn: '2026-12-10',
            expiryKind: 'LABEL',
            storageLocation: 'Cellar',
            image,
          }),
        ],
      }),
    );

    const item = renderHook(() => usePantryItem('i1')).result.current;

    expect(item).toMatchObject({
      heldQuantity: 3,
      isLowStock: true,
      expiresOn: '2026-12-10',
      expiryKind: 'LABEL',
      storageLocationName: 'Cellar',
    });
    expect(item?.image).toEqual(image);
  });

  it('reads a stack with no photo or location as having none', () => {
    seedDevice(aPantry({ id: 'p1', items: [aPantryItem({ id: 'i1' })] }));

    const item = renderHook(() => usePantryItem('i1')).result.current;

    expect(item?.image).toEqual({
      entryImage: null,
      renditions: [],
      originalUrl: null,
    });
    expect(item?.storageLocationName).toBeNull();
  });

  // A column the row never filled (an update added it before the row was
  // read in full) would show what it does not have.
  it('reads nothing of a row missing a field it reads', async () => {
    seedDevice();
    landListSeed({ __typename: 'PantryItem', id: 'i1', itemName: 'Milk' });
    landListSeed({ __typename: 'PantryItem', id: 'i1', quantity: null });

    expect(renderHook(() => usePantryItem('i1')).result.current).toBeNull();
    const { result } = renderHook(() => usePantryItems(['i1']));
    await drainTimers();
    expect(result.current).toEqual([]);
  });

  it('reads nothing for an id the device does not hold', () => {
    seedDevice();

    expect(renderHook(() => usePantryItem('i9')).result.current).toBeNull();
    expect(
      renderHook(() => usePantryItemBatch(null)).result.current,
    ).toBeNull();
  });

  it("lists a stack's own batches", async () => {
    seedDevice(
      pantryWith(
        [aPantryItemBatch({ id: 'r1' }), aPantryItemBatch({ id: 'r2' })],
        [aPantryItemBatch({ id: 'b1' })],
      ),
    );
    const { result } = renderHook(() => usePantryItemBatches('rice'));
    await drainTimers();

    expect(result.current.map(batch => batch.id).sort()).toEqual(['r1', 'r2']);
  });

  it("keeps a batch's value while another stack's batch changes", async () => {
    const rice = [aPantryItemBatch({ id: 'r1', quantity: 2 })];
    seedDevice(pantryWith(rice, [aPantryItemBatch({ id: 'b1', quantity: 1 })]));
    const { result } = renderHook(() => usePantryItemBatches('rice'));
    await drainTimers();
    const [before] = result.current;

    await drained(async () => {
      seedDevice(
        pantryWith(rice, [aPantryItemBatch({ id: 'b1', quantity: 4 })]),
      );
      await Promise.resolve();
    });

    expect(result.current[0]).toBe(before);
  });

  it('reads a changed batch anew', async () => {
    seedDevice(pantryWith([aPantryItemBatch({ id: 'r1', quantity: 2 })], []));
    const { result } = renderHook(() => usePantryItemBatches('rice'));
    await drainTimers();

    await drained(async () => {
      seedDevice(pantryWith([aPantryItemBatch({ id: 'r1', quantity: 5 })], []));
      await Promise.resolve();
    });

    expect(result.current[0]?.quantity).toBe(5);
  });

  it('lists the stacks of the ids it holds, in their order', async () => {
    seedDevice(...twoPantries());
    const { result } = renderHook(() =>
      usePantryItems(['oats', 'lentils', 'rice']),
    );
    await drainTimers();

    expect(result.current.map(({ id, itemId }) => [id, itemId])).toEqual([
      ['oats', 'item-oats'],
      ['rice', 'item-grain'],
    ]);
  });

  it("keeps a stack's value while another stack changes", async () => {
    seedDevice(...twoPantries());
    const { result } = renderHook(() => usePantryItems(['beans', 'rice']));
    await drainTimers();
    const rice = () => result.current.find(stack => stack.id === 'rice');
    const before = rice();

    await drained(async () => {
      seedDevice(
        aPantry({
          id: 'p1',
          items: [aPantryItem({ id: 'beans', quantity: 4 })],
        }),
      );
      await Promise.resolve();
    });

    expect(result.current.find(stack => stack.id === 'beans')?.quantity).toBe(
      4,
    );
    expect(rice()).toBe(before);
  });

  it("lists a pantry's stacks, newest added first", async () => {
    seedDevice(
      aPantry({
        id: 'p1',
        items: [
          aPantryItem({ id: 'beans', createdAt: '2026-01-01T00:00:00.000Z' }),
          aPantryItem({ id: 'rice', createdAt: '2026-02-01T00:00:00.000Z' }),
        ],
      }),
      aPantry({ id: 'p2', items: [aPantryItem({ id: 'oats' })] }),
    );
    const { result } = renderHook(() => usePantryItemsIn('p1'));
    await drainTimers();

    expect(result.current?.map(stack => stack.id)).toEqual(['rice', 'beans']);
  });

  it('reads a pantry the feed has not read in full as not held', async () => {
    seedDevice(anAccount());
    const { result } = renderHook(() => usePantryItemsIn('p1'));
    await drainTimers();

    expect(result.current).toBeUndefined();
  });

  it('lists nothing in a pantry the person no longer reaches', async () => {
    seedDevice(...twoPantries());
    const { result } = renderHook(() => usePantryItemsIn('p9'));
    await drainTimers();

    expect(result.current).toEqual([]);
  });

  it("keeps a pantry's list while another pantry changes", async () => {
    seedDevice(...twoPantries());
    const { result, rerender } = renderHook(() => usePantryItemsIn('p1'));
    await drainTimers();
    const before = result.current;
    rerender({});

    await drained(async () => {
      seedDevice(
        aPantry({
          id: 'p2',
          items: [aPantryItem({ id: 'oats', quantity: 4 })],
        }),
      );
      await Promise.resolve();
    });

    expect(before).toHaveLength(2);
    expect(result.current).toBe(before);
  });
});
