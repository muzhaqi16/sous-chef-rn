import { act } from '@testing-library/react-native';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import type { StackAnswer } from '#features/pantry/domain/stockCheck';
import { useRecordStockCheck, useStacksLeftToCheck } from '../stockCheckData';
import type { RecordedCheck } from '../stockCheckData';

/** The kitchen's eggs, as the server holds them at `version`. */
const kitchen = (version: number) =>
  aPantry({
    id: 'pantry-1',
    items: [aPantryItem({ id: 'eggs', name: 'Eggs', version })],
  });

/** The eggs as the check shows them, and the write that records an answer. */
const checkOn = (server: EdgeServer) =>
  renderHookOnDevice(
    () => ({
      stacks: useStacksLeftToCheck(['eggs']),
      record: useRecordStockCheck(),
    }),
    { seed: [kitchen(4)], link: server.link },
  );

const recordOn = async (
  record: (
    pantryId: string,
    answers: readonly StackAnswer[],
  ) => Promise<RecordedCheck>,
  answers: readonly StackAnswer[],
) => {
  let recorded: RecordedCheck | undefined;
  await act(async () => {
    recorded = await record('pantry-1', answers);
  });
  return recorded;
};

describe('a stock check', () => {
  it('records an answer against the stack as it was answered, though it moved since', async () => {
    const server = new EdgeServer().answers(RecordPantryStockCheckDocument, {
      recordPantryStockCheck: {
        __typename: 'RecordPantryStockCheckPayload',
        results: [
          {
            pantryItemId: 'eggs',
            didSucceed: false,
            failure: { code: 'VERSION_CONFLICT', issues: [] },
          },
        ],
      },
    });
    const { result } = checkOn(server);
    const [answered] = result.current.stacks;
    if (!answered) throw new Error('the eggs are not held');
    // Another member's change lands while the sheet is open.
    act(() => seedDevice(kitchen(5)));

    const recorded = await recordOn(result.current.record, [
      {
        id: 'eggs',
        name: answered.name,
        seen: answered.seen,
        stillGood: null,
        choice: { answer: 'USED_UP' },
      },
    ]);

    expect(server.requestsFor(RecordPantryStockCheckDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          entries: [{ pantryItemId: 'eggs', answer: 'USED_UP', version: 4 }],
        }),
      }),
    ]);
    expect(recorded).toEqual({
      sent: true,
      isAnswered: true,
      refused: [
        {
          pantryItemId: 'eggs',
          kind: 'versionConflict',
          code: 'VERSION_CONFLICT',
          field: null,
        },
      ],
      frozen: [],
    });
  });

  it('sends nothing for an answer judged from another stack', async () => {
    const server = new EdgeServer().answers(RecordPantryStockCheckDocument, {
      recordPantryStockCheck: null,
    });
    const { result } = checkOn(server);
    const [eggs] = result.current.stacks;
    if (!eggs) throw new Error('the eggs are not held');

    const recorded = await recordOn(result.current.record, [
      {
        id: 'milk',
        name: 'Milk',
        seen: eggs.seen,
        stillGood: null,
        choice: { answer: 'STILL_HAVE' },
      },
    ]);

    expect(recorded).toEqual({
      sent: false,
      isAnswered: false,
      refused: [],
      frozen: [],
    });
    expect(server.requestsFor(RecordPantryStockCheckDocument)).toEqual([]);
  });
});
