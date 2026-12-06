import { renderHook } from '@testing-library/react-native';
import { landListSeed } from '#/test-utils/apolloMockProvider';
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
  it('reads nothing of a row missing a field it reads', () => {
    seedDevice();
    landListSeed({ __typename: 'PantryItem', id: 'i1', itemName: 'Milk' });
    landListSeed({ __typename: 'PantryItem', id: 'i1', quantity: null });

    expect(renderHook(() => usePantryItem('i1')).result.current).toBeNull();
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
});
