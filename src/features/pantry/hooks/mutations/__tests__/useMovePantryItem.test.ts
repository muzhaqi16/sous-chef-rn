'use no memo';

import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import { useMovePantryItem } from '#features/pantry/hooks/mutations/useMovePantryItem';
import { alertService } from '#services/alertService';
import { ErrorCode } from '#graphql/generated/schemaTypes';

type Result = MockDataFor<
  typeof ChangePantryItemItemDocument
>['changePantryItemItem'];

const moved = (receiptCorrectionRecorded: boolean): Result => ({
  __typename: 'ChangePantryItemItemPayload',
  receiptCorrectionRecorded,
  pantryItem: { __typename: 'PantryItem', id: 'stack-1' },
});

const STACK = { id: 'stack-1', version: 4 };

const render = (result: Result) => {
  const move = recordMock(ChangePantryItemItemDocument, {
    data: { changePantryItemItem: result },
  });
  const hook = renderHookWithApollo(() => useMovePantryItem(), {
    operationMocks: [move.mock],
  });
  return { ...hook, fired: move.fired };
};

const moveTo = async (
  result: ReturnType<typeof render>['result'],
  onConflictRefresh = jest.fn(),
) => {
  let outcome;
  await act(async () => {
    outcome = await result.current.moveToItem(
      STACK,
      'produce-bananas',
      onConflictRefresh,
    );
  });
  return outcome;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useMovePantryItem', () => {
  it('moves the stack, sending the version it was read at', async () => {
    const { result, fired } = render(moved(false));

    const outcome = await moveTo(result);

    expect(outcome).toEqual({
      status: 'moved',
      receiptCorrectionRecorded: false,
    });
    expect(fired).toEqual([
      expect.objectContaining({
        input: {
          id: 'stack-1',
          itemId: 'produce-bananas',
          version: 4,
        },
      }),
    ]);
  });

  it('says when the next receipts will read the lines as the new item', async () => {
    const { result } = render(moved(true));

    expect(await moveTo(result)).toEqual({
      status: 'moved',
      receiptCorrectionRecorded: true,
    });
  });

  it('names the stack the pantry already holds, and reports nothing itself', async () => {
    const { result } = render({
      __typename: 'DuplicatePantryItemError',
      code: ErrorCode.Conflict,
      message: 'Already stocked',
      existingPantryItemIds: ['stack-9'],
    });

    expect(await moveTo(result)).toEqual({
      status: 'duplicate',
      existingPantryItemId: 'stack-9',
    });
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('offers a refresh when the stack changed since it was read', async () => {
    const { result } = render({
      __typename: 'ConflictError',
      code: ErrorCode.VersionConflict,
      message: 'Stale',
    });
    const onConflictRefresh = jest.fn();

    expect(await moveTo(result, onConflictRefresh)).toEqual({
      status: 'failed',
    });
    const [, , buttons] = jest.mocked(alertService.alert).mock.calls[0] ?? [];
    buttons?.find(button => button.text === 'Refresh')?.onPress?.();
    expect(onConflictRefresh).toHaveBeenCalled();
  });

  it('reports any other refusal and answers that nothing moved', async () => {
    const { result } = render({
      __typename: 'ForbiddenError',
      code: ErrorCode.Forbidden,
      message: 'Not allowed',
    });

    expect(await moveTo(result)).toEqual({ status: 'failed' });
    expect(alertService.alert).toHaveBeenCalledWith(
      "Couldn't move this entry",
      expect.any(String),
    );
  });
});
