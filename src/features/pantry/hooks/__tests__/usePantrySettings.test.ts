import { act } from '@testing-library/react-native';
import type { MockDataFor, MockFor } from '#/test-utils/apolloMockProvider';
import {
  inputOf,
  landListSeed,
  recordMock,
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { heldReplica } from '#replica/heldReplica';
import { decodeRow } from '#replica/rowTables';
import { PANTRY_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { usePantrySettings } from '#features/pantry/hooks/usePantrySettings';
import {
  MarkPantryAsDefaultDocument,
  UpdatePantryDocument,
} from '#features/pantry/graphql/pantry.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';

// Its midnight timer re-arms itself, so a mounted watch never drains.
jest.mock('#hooks/app/useToday', () => ({
  useToday: () => jest.requireActual('#utils/dateUtils').todayKey(),
}));

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => jest.clearAllMocks());

holdListsInReplica();

/** The pantry as the feed read it. */
const landPantryRow = (fields: Record<string, unknown> = {}) =>
  landListSeed([
    {
      __typename: 'Pantry',
      id: 'pantry-1',
      homeId: 'home-1',
      name: 'Larder',
      description: 'Cold room',
      version: 5,
      ...fields,
    },
  ]);

/** The pantry as the device shows it now, its pending writes included. */
const heldPantry = () => {
  const [row] =
    heldReplica()?.read(`SELECT * FROM ${PANTRY_TABLE.name} WHERE id = ?`, [
      'pantry-1',
    ]) ?? [];
  return row ? decodeRow(PANTRY_TABLE, row) : null;
};

/**
 * `markPantryAsDefault` returns an errors-as-data union: a refusal arrives in
 * `data` with its own `__typename` and sets no `result.error` at all. Reading
 * the absence of an error as success puts the switch back on for a flag the
 * server refused to set.
 */
const markDefault = (
  payload: Record<string, unknown>,
): MockFor<typeof MarkPantryAsDefaultDocument> => ({
  request: {
    query: MarkPantryAsDefaultDocument,
    variables: ({ input }) => input.id === 'pantry-1',
  },
  result: { data: { markPantryAsDefault: payload } },
});

const renderSettings = (mocks: MockedResponse[]) =>
  renderHookWithApollo(
    () => usePantrySettings({ pantryId: 'pantry-1', homeId: 'home-1' }),
    { operationMocks: mocks },
  );

describe('usePantrySettings.setDefault', () => {
  it('reports a refusal as failure, not success', async () => {
    const { result } = renderSettings([
      markDefault({
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        issues: [{ path: 'id' }],
      }),
    ]);

    await drainTimers();
    expect(result.current.setDefault).toBeDefined();
    await expect(
      drained(() => result.current.setDefault('pantry-1')),
    ).resolves.toBe(false);
  });

  it('reports a NotFoundError as failure', async () => {
    const { result } = renderSettings([
      markDefault({
        __typename: 'NotFoundError',
        code: ErrorCode.NotFound,
      }),
    ]);

    await drainTimers();
    expect(result.current.setDefault).toBeDefined();
    await expect(
      drained(() => result.current.setDefault('pantry-1')),
    ).resolves.toBe(false);
  });

  it('keeps the switch on for a write the offline queue took', async () => {
    // The queue resolves a queued write with its payload field null. Reading
    // that as a refusal put the switch back while the write stayed queued.
    const { result } = renderSettings([
      recordMock(MarkPantryAsDefaultDocument, {
        data: { markPantryAsDefault: null },
        partial: true,
      }).mock,
    ]);

    await drainTimers();
    expect(result.current.setDefault).toBeDefined();
    await expect(
      drained(() => result.current.setDefault('pantry-1')),
    ).resolves.toBe(true);
  });

  it('reports the success payload as success', async () => {
    const { result } = renderSettings([
      markDefault({
        __typename: 'MarkPantryAsDefaultPayload',
        pantry: {
          __typename: 'Pantry',
          id: 'pantry-1',
          name: 'Kitchen',
          homeId: 'home-1',
        },
      }),
    ]);

    await drainTimers();
    expect(result.current.setDefault).toBeDefined();
    await expect(
      drained(() => result.current.setDefault('pantry-1')),
    ).resolves.toBe(true);
  });
});

describe('usePantrySettings, a toggle and a save inside one round trip', () => {
  // The default toggle moves the pantry's version server-side, and a save
  // sent alongside it at the old one was refused as changed elsewhere.
  it('sends the save at the version the toggle answered with', async () => {
    landPantryRow();
    const markDefaultMock = recordMock(MarkPantryAsDefaultDocument, {
      data: {
        markPantryAsDefault: {
          __typename: 'MarkPantryAsDefaultPayload',
          pantry: { __typename: 'Pantry', id: 'pantry-1', version: 6 },
        },
      },
      held: true,
    });
    const save = recordMock(UpdatePantryDocument, {
      dataFor: (vars): MockDataFor<typeof UpdatePantryDocument> => ({
        updatePantry: {
          __typename: 'UpdatePantryPayload',
          pantry: {
            __typename: 'Pantry',
            id: 'pantry-1',
            version: Number(inputOf(vars).version) + 1,
          },
        },
      }),
    });
    const { result } = renderHookWithApollo(
      () => usePantrySettings({ pantryId: 'pantry-1', homeId: 'home-1' }),
      { operationMocks: [markDefaultMock.mock, save.mock] },
    );

    let both: Promise<unknown> = Promise.resolve();
    await act(async () => {
      both = Promise.all([
        result.current.setDefault('pantry-1'),
        result.current.savePantryFields('pantry-1', {
          name: 'Kitchen',
          description: '',
        }),
      ]);
    });
    // The save waits for the toggle's answer.
    expect(markDefaultMock.fired).toHaveLength(1);
    expect(save.fired).toEqual([]);

    await drained(async () => {
      markDefaultMock.release();
      await both;
    });

    expect(save.fired).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ id: 'pantry-1', version: 6 }),
      }),
    ]);
  });
});

describe('usePantrySettings.savePantryFields', () => {
  const saveMock = () =>
    recordMock(UpdatePantryDocument, {
      dataFor: (vars): MockDataFor<typeof UpdatePantryDocument> => ({
        updatePantry: {
          __typename: 'UpdatePantryPayload',
          pantry: {
            __typename: 'Pantry',
            id: 'pantry-1',
            name: String(inputOf(vars).name),
            description: String(inputOf(vars).description),
            version: Number(inputOf(vars).version) + 1,
          },
        },
      }),
    });

  it('states the version the device holds on the save', async () => {
    landPantryRow();
    const save = saveMock();
    const { result } = renderHookWithApollo(
      () => usePantrySettings({ pantryId: 'pantry-1', homeId: 'home-1' }),
      { operationMocks: [save.mock] },
    );

    let saved: unknown = 'unset';
    saved = await drained(() =>
      result.current.savePantryFields('pantry-1', {
        name: 'Kitchen',
        description: '',
      }),
    );

    expect(saved).toBe(true);
    expect(save.fired).toEqual([
      {
        input: { id: 'pantry-1', name: 'Kitchen', description: '', version: 5 },
      },
    ]);
    expect(heldPantry()).toMatchObject({ name: 'Kitchen', description: '' });
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  // Without the pantry's row there is no version to save at.
  it('sends nothing, and says so, for a pantry the device does not hold', async () => {
    const save = saveMock();
    const { result } = renderHookWithApollo(
      () => usePantrySettings({ pantryId: 'pantry-1', homeId: 'home-1' }),
      { operationMocks: [save.mock] },
    );

    const saved = await drained(() =>
      result.current.savePantryFields('pantry-1', {
        name: 'Kitchen',
        description: '',
      }),
    );

    expect(saved).toBe(false);
    expect(save.fired).toEqual([]);
    expect(alertService.alert).toHaveBeenCalled();
  });
});
