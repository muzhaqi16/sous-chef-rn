'use no memo';

import { act } from '@testing-library/react-native';
import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import {
  landListSeed,
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  heldStacks,
  landPantry,
  stackRow,
} from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import {
  CreatePantryItemDocument,
  DeletePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import {
  AcquisitionMethod,
  ErrorCode,
  ItemCondition,
  StorageState,
} from '#graphql/generated/schemaTypes';
import { usePantryItemSelection } from '../usePantryItemSelection';

// Its midnight timer re-arms itself, so a mounted watch never drains.
jest.mock('#hooks/app/useToday', () => ({
  useToday: () => jest.requireActual('#utils/dateUtils').todayKey(),
}));

jest.mock('#services/errorService');

/** The eggs stack pantry p1 holds. */
const eggs = (over: { version?: number; catalogId?: string } = {}) => ({
  ...stackRow('p1', { id: 'pi-1', itemName: 'Eggs' }),
  version: over.version ?? 1,
  itemId: over.catalogId ?? 'cat-eggs',
  item: { __typename: 'Item', id: over.catalogId ?? 'cat-eggs', version: 1 },
});

const ONBOARDING_INPUT = {
  item: { id: 'cat-milk' },
  amount: { measured: { quantity: 1 } },
  storage: {
    storageState: StorageState.Ambient,
    condition: ItemCondition.Good,
  },
  purchase: { acquisitionMethod: AcquisitionMethod.Purchased },
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
});

const rows = () => heldStacks('p1');
const catalogIds = () => rows().map(row => row.item.id);
const rowIds = () => rows().map(row => row.id);

holdListsInReplica();

/** The selection over pantry p1, which holds the eggs stack. */
async function setup(mutationMock?: ReturnType<typeof recordMock>) {
  landPantry({ id: 'p1' });
  landListSeed([eggs()]);
  const rendered = renderHookWithApollo(() => usePantryItemSelection('p1'), {
    operationMocks: mutationMock ? [mutationMock.mock] : [],
  });
  await drainTimers();
  expect(rendered.result.current.hasLoaded).toBe(true);
  expect(rowIds()).toEqual(['pi-1']);
  return rendered;
}

describe('usePantryItemSelection.addItem', () => {
  it('shows an offline (queued) create in the pantry list and keeps it', async () => {
    const data: MockDataFor<typeof CreatePantryItemDocument> = {
      createPantryItem: null,
    };
    const queued = recordMock(CreatePantryItemDocument, {
      data,
      partial: true,
    });
    const { result } = await setup(queued);

    let outcome: unknown;
    outcome = await drained(() =>
      result.current.addItem('Milk', ONBOARDING_INPUT),
    );

    expect(outcome).toEqual({ status: 'added' });
    expect(catalogIds()).toContain('cat-milk');
    const added = rows().find(r => r.item.id === 'cat-milk');
    expect(added?.itemName).toBe('Milk');
    expect(added?.storageState).toBe(StorageState.Ambient);
    expect(rows()).toHaveLength(2);
    expect(queued.fired).toEqual([
      {
        input: expect.objectContaining({
          ...ONBOARDING_INPUT,
          id: added?.id,
          pantryId: 'p1',
        }),
      },
    ]);
  });

  it('withdraws the row, count included, when the server refuses the create', async () => {
    const data: MockDataFor<typeof CreatePantryItemDocument> = {
      createPantryItem: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        issues: [{ path: 'item.id' }],
      },
    };
    const refused = recordMock(CreatePantryItemDocument, {
      data,
    });
    const { result } = await setup(refused);

    let outcome: unknown;
    await drained(async () => {
      const pending = result.current.addItem('Milk', ONBOARDING_INPUT);
      expect(catalogIds()).toContain('cat-milk');
      outcome = await pending;
    });

    expect(outcome).toMatchObject({
      status: 'rejected',
      reason: expect.any(String),
    });
    expect(catalogIds()).not.toContain('cat-milk');
    expect(rows()).toHaveLength(1);
  });

  // USM-2: picking a product the pantry already holds joins its stack. The
  // minted row goes, and the stack it joined is the one the pantry shows.
  it('joins a product the pantry already holds, with no alert', async () => {
    const data: MockDataFor<typeof CreatePantryItemDocument> = {
      createPantryItem: {
        __typename: 'CreatePantryItemPayload',
        // Another id than the minted one: the stack it joined.
        pantryItem: { __typename: 'PantryItem', id: 'pi-1', pantryId: 'p1' },
      },
    };
    const joined = recordMock(CreatePantryItemDocument, { data });
    const { result } = await setup(joined);

    let outcome: unknown;
    outcome = await drained(() =>
      result.current.addItem('Milk', ONBOARDING_INPUT),
    );

    expect(outcome).toEqual({ status: 'added' });
    expect(joined.fired[0]).toMatchObject({ input: { forceAdd: true } });
    const { alertService } = jest.requireMock('#services/alertService');
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});

describe('usePantryItemSelection.removeItem', () => {
  it('removes the row before the delete settles and keeps the removal when it is queued', async () => {
    const data: MockDataFor<typeof DeletePantryItemDocument> = {
      deletePantryItem: null,
    };
    const queued = recordMock(DeletePantryItemDocument, {
      data,
      partial: true,
    });
    const { result } = await setup(queued);

    await drained(async () => {
      const pending = result.current.removeItem('pi-1');
      expect(rowIds()).not.toContain('pi-1');
      await pending;
    });

    expect(queued.fired).toEqual([{ input: { id: 'pi-1' } }]);
    expect(rows()).toEqual([]);
  });

  it('shows the row again when the server refuses the delete', async () => {
    const data: MockDataFor<typeof DeletePantryItemDocument> = {
      deletePantryItem: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
      },
    };
    const refused = recordMock(DeletePantryItemDocument, {
      data,
    });
    const { result } = await setup(refused);

    await drained(() => result.current.removeItem('pi-1'));

    expect(rowIds()).toEqual(['pi-1']);
  });
});

describe('usePantryItemSelection index', () => {
  it('follows a row relinked to another catalog item', async () => {
    const { result } = await setup();
    expect([...result.current.existingCatalogIds]).toEqual(['cat-eggs']);

    act(() => landListSeed([eggs({ version: 2, catalogId: 'cat-milk' })]));

    expect([...result.current.existingCatalogIds]).toEqual(['cat-milk']);
    expect(result.current.existingItemMap.get('cat-milk')).toBe('pi-1');
  });
});
