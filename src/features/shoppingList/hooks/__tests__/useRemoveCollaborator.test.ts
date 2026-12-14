import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { RemoveCollaboratorDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { useRemoveCollaborator } from '#features/shoppingList/hooks/useRemoveCollaborator';

type Answer = (server: EdgeServer) => EdgeServer;

const applied: Answer = server =>
  server.answers(RemoveCollaboratorDocument, {
    removeShoppingListCollaborator: {
      __typename: 'RemoveShoppingListCollaboratorPayload',
      converged: false,
      shoppingListCollaborator: { id: 'collab-1' },
    },
  });
// Removed twice: the server reads the missing row as the removal it asked for.
const converged: Answer = server =>
  server.answers(RemoveCollaboratorDocument, {
    removeShoppingListCollaborator: {
      __typename: 'RemoveShoppingListCollaboratorPayload',
      converged: true,
      shoppingListCollaborator: null,
    },
  });
// The list itself was deleted meanwhile, so there is no row to find.
const notFound: Answer = server =>
  server.answers(RemoveCollaboratorDocument, {
    removeShoppingListCollaborator: {
      __typename: 'NotFoundError',
      code: ErrorCode.NotFound,
    },
  });
const forbidden: Answer = server =>
  server.answers(RemoveCollaboratorDocument, {
    removeShoppingListCollaborator: {
      __typename: 'ForbiddenError',
      code: ErrorCode.Forbidden,
    },
  });

const removal = (answer: Answer) =>
  renderHookOnDevice(() => useRemoveCollaborator(), {
    link: answer(new EdgeServer()).link,
  }).result;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useRemoveCollaborator', () => {
  it.each([
    ['removed', applied],
    ['a repeat answered as converged', converged],
    ['a repeat answered as not found', notFound],
  ])('removes the collaborator, with no error, when %s', async (_, answer) => {
    const result = removal(answer);

    let removed: boolean | undefined;
    await act(async () => {
      removed = await result.current.removeCollaborator('collab-1');
    });

    expect(removed).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('shows a refusal that is not a removal', async () => {
    const result = removal(forbidden);

    let removed: boolean | undefined;
    await act(async () => {
      removed = await result.current.removeCollaborator('collab-1');
    });

    expect(removed).toBe(false);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});

describe('leaveList', () => {
  const leave = async (answer: Answer) => {
    const result = removal(answer);
    const onSuccess = jest.fn();
    const onError = jest.fn();
    await act(async () => {
      await result.current.leaveList('collab-1', { onSuccess, onError });
    });
    return { onSuccess, onError };
  };

  it.each([
    ['left', applied],
    ['a repeat answered as converged', converged],
    ['a repeat answered as not found', notFound],
  ])('leaves the list, with no error, when %s', async (_, answer) => {
    const { onSuccess, onError } = await leave(answer);

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('stays on the list and reports a refusal that is not a removal', async () => {
    const { onSuccess, onError } = await leave(forbidden);

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
