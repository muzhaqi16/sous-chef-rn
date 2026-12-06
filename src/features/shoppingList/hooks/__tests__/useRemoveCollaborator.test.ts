import { act } from '@testing-library/react-native';
import {
  type MockDataFor,
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { RemoveCollaboratorDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { useRemoveCollaborator } from '#features/shoppingList/hooks/useRemoveCollaborator';

type Answer = MockDataFor<
  typeof RemoveCollaboratorDocument
>['removeShoppingListCollaborator'];

const APPLIED: Answer = {
  __typename: 'RemoveShoppingListCollaboratorPayload',
  converged: false,
  collaborator: { __typename: 'ShoppingListCollaborator', id: 'collab-1' },
};
// Removed twice: the server reads the missing row as the removal it asked for.
const CONVERGED: Answer = {
  __typename: 'RemoveShoppingListCollaboratorPayload',
  converged: true,
  collaborator: null,
};
// The list itself was deleted meanwhile, so there is no row to find.
const NOT_FOUND: Answer = {
  __typename: 'NotFoundError',
  code: ErrorCode.NotFound,
};
const FORBIDDEN: Answer = {
  __typename: 'ForbiddenError',
  code: ErrorCode.Forbidden,
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useRemoveCollaborator', () => {
  const removeAnswered = async (answer: Answer) => {
    const { mock } = recordMock(RemoveCollaboratorDocument, {
      data: { removeShoppingListCollaborator: answer },
    });
    const { result } = renderHookWithApollo(() => useRemoveCollaborator(), {
      operationMocks: [mock],
    });
    let removed: boolean | undefined;
    await act(async () => {
      removed = await result.current.removeCollaborator('collab-1');
    });
    return removed;
  };

  it.each([
    ['removed', APPLIED],
    ['a repeat answered as converged', CONVERGED],
    ['a repeat answered as not found', NOT_FOUND],
  ])('removes the collaborator, with no error, when %s', async (_, answer) => {
    const removed = await removeAnswered(answer);

    expect(removed).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('shows a refusal that is not a removal', async () => {
    const removed = await removeAnswered(FORBIDDEN);

    expect(removed).toBe(false);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});

describe('leaveList', () => {
  const leaveAnswered = async (answer: Answer) => {
    const { mock } = recordMock(RemoveCollaboratorDocument, {
      data: { removeShoppingListCollaborator: answer },
    });
    const onSuccess = jest.fn();
    const onError = jest.fn();
    const { result } = renderHookWithApollo(() => useRemoveCollaborator(), {
      operationMocks: [mock],
    });
    await act(async () => {
      await result.current.leaveList('collab-1', { onSuccess, onError });
    });
    return { onSuccess, onError };
  };

  it.each([
    ['left', APPLIED],
    ['a repeat answered as converged', CONVERGED],
    ['a repeat answered as not found', NOT_FOUND],
  ])('leaves the list, with no error, when %s', async (_, answer) => {
    const { onSuccess, onError } = await leaveAnswered(answer);

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('stays on the list and reports a refusal that is not a removal', async () => {
    const { onSuccess, onError } = await leaveAnswered(FORBIDDEN);

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
