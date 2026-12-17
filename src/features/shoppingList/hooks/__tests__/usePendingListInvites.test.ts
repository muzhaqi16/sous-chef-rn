import { act } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { CollaboratorRole, ErrorCode } from '#graphql/generated/schemaTypes';
import {
  AcceptShoppingListInviteDocument,
  DeclineShoppingListInviteDocument,
} from '#features/shoppingList/graphql/collaboration.generated';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { GetPendingListInvitesDocument } from '../usePendingListInvites.generated';
import { usePendingListInvites } from '../usePendingListInvites';

const USER_ID = 'user-1';

/** Alice's invites, as the server holds them pending: Weekly groceries and Party. */
const pendingFor = (server: EdgeServer, ...lists: ('list-1' | 'list-2')[]) =>
  server.answers(GetPendingListInvitesDocument, {
    me: {
      __typename: 'User',
      id: USER_ID,
      pendingShoppingListInvitesConnection: {
        edges: lists.map(listId => ({
          node: {
            id: listId === 'list-1' ? 'inv-1' : 'inv-2',
            role: CollaboratorRole.Editor,
            inviterName: 'Alice',
            shoppingList: {
              id: listId,
              name: listId === 'list-1' ? 'Weekly groceries' : 'Party',
            },
          },
        })),
      },
    },
  });

const requireVerifiedEmail = jest.fn(() => true);

/** The hook over both invites, read; `answer` states how the server answers next. */
async function withPendingInvites(answer: (server: EdgeServer) => EdgeServer) {
  const server = answer(pendingFor(new EdgeServer(), 'list-1', 'list-2'));
  const onAccepted = jest.fn();
  const { result } = renderHookOnDevice(
    () => usePendingListInvites({ onAccepted, requireVerifiedEmail }),
    { link: server.link },
  );
  await server.answered(GetPendingListInvitesDocument);
  expect(result.current.invites).toHaveLength(2);
  const [groceries] = result.current.invites;
  if (!groceries) throw new Error('no invite listed');
  return {
    server,
    result,
    onAccepted,
    groceries,
    shown: () => result.current.invites.map(invite => invite.id),
    reads: () => server.requestsFor(GetPendingListInvitesDocument).length,
  };
}

const refusingAccept =
  (refusal: {
    __typename: 'NotFoundError' | 'ValidationError' | 'ForbiddenError';
    code: ErrorCode;
    issues?: { path: string }[];
  }) =>
  (server: EdgeServer) =>
    server.answers(AcceptShoppingListInviteDocument, {
      acceptShoppingListInvite: refusal,
    });

/** Presses the decline alert's destructive button. */
const confirmDecline = async () => {
  const [, , buttons] = jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
  await act(async () => {
    buttons?.find(button => button.style === 'destructive')?.onPress?.();
  });
};

/** Waits for the server's answer to `document`, and what it starts. */
const answered = async (server: EdgeServer, document: DocumentNode) => {
  await server.answered(document);
  await act(async () => undefined);
};

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: USER_ID,
      email: 'invitee@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
  });
});

afterEach(() => {
  useStore.setState({ user: null });
});

describe('usePendingListInvites', () => {
  it('lists each invite with its list, sender and role', async () => {
    const { result } = await withPendingInvites(server => server);

    expect(result.current.invites).toEqual([
      {
        id: 'inv-1',
        listName: 'Weekly groceries',
        inviterName: 'Alice',
        role: CollaboratorRole.Editor,
      },
      {
        id: 'inv-2',
        listName: 'Party',
        inviterName: 'Alice',
        role: CollaboratorRole.Editor,
      },
    ]);
  });

  it('takes the accepted invite out', async () => {
    const { server, result, onAccepted, groceries, shown } =
      await withPendingInvites(answering =>
        answering.answers(AcceptShoppingListInviteDocument, {
          acceptShoppingListInvite: {
            __typename: 'AcceptShoppingListInvitePayload',
            shoppingListCollaborator: { id: 'inv-1' },
            shoppingList: { version: 1, id: 'list-1' },
          },
        }),
      );

    act(() => result.current.accept(groceries));
    await answered(server, AcceptShoppingListInviteDocument);

    expect(onAccepted).toHaveBeenCalledWith('list-1');
    expect(server.requestsFor(AcceptShoppingListInviteDocument)).toEqual([
      { input: { id: 'inv-1' } },
    ]);
    expect(shown()).toEqual(['inv-2']);
    expect(toastService.success).toHaveBeenCalledWith(
      'You can now collaborate on Weekly groceries',
    );
    expect(result.current.answering).toBeNull();
  });

  it('removes a declined invite once the decline is confirmed', async () => {
    const { server, result, groceries, shown } = await withPendingInvites(
      answering =>
        answering.answers(DeclineShoppingListInviteDocument, {
          declineShoppingListInvite: {
            __typename: 'DeclineShoppingListInvitePayload',
            shoppingListInvite: { id: 'inv-1' },
            shoppingList: null,
          },
        }),
    );

    act(() => result.current.decline(groceries));
    expect(server.requestsFor(DeclineShoppingListInviteDocument)).toEqual([]);
    await confirmDecline();
    await answered(server, DeclineShoppingListInviteDocument);

    expect(server.requestsFor(DeclineShoppingListInviteDocument)).toEqual([
      { input: { id: 'inv-1' } },
    ]);
    expect(toastService.success).toHaveBeenCalledWith(
      'Declined invitation to Weekly groceries',
    );
    expect(shown()).toEqual(['inv-2']);
  });

  it('drops an invite no longer pending, says so, and re-reads the rest', async () => {
    const { server, result, groceries, shown, reads } =
      await withPendingInvites(
        refusingAccept({
          __typename: 'NotFoundError',
          code: ErrorCode.NotFound,
        }),
      );
    pendingFor(server, 'list-2');

    act(() => result.current.accept(groceries));
    await answered(server, AcceptShoppingListInviteDocument);
    await server.answered(GetPendingListInvitesDocument, 2);

    expect(reads()).toBe(2);
    expect(toastService.error).toHaveBeenCalledWith(
      'This invitation is no longer available. It may have been used, declined, or expired.',
    );
    expect(shown()).toEqual(['inv-2']);
  });

  it('drops an expired invite and says it expired, reading nothing again', async () => {
    const { server, result, groceries, shown, reads } =
      await withPendingInvites(
        refusingAccept({
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          issues: [{ path: 'id' }],
        }),
      );

    act(() => result.current.accept(groceries));
    await answered(server, AcceptShoppingListInviteDocument);

    expect(toastService.error).toHaveBeenCalledWith(
      'This invitation has expired',
    );
    expect(reads()).toBe(1);
    expect(shown()).toEqual(['inv-2']);
  });

  // Signed in as somebody else: the invite is still there for its invitee.
  it('keeps a forbidden invite and explains the account mismatch', async () => {
    const { server, result, groceries, shown } = await withPendingInvites(
      refusingAccept({
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
      }),
    );

    act(() => result.current.accept(groceries));
    await answered(server, AcceptShoppingListInviteDocument);

    expect(alertService.alert).toHaveBeenCalledWith(
      'Signed in as a different account',
      'This invitation was sent to someone else. Sign in with the invited account to accept it.',
    );
    expect(shown()).toEqual(['inv-1', 'inv-2']);
  });

  it('keeps the invite when the accept never reaches the server', async () => {
    const { server, result, groceries, shown } = await withPendingInvites(
      answering =>
        answering.fails(
          AcceptShoppingListInviteDocument,
          new Error('Network request failed'),
        ),
    );

    act(() => result.current.accept(groceries));
    await answered(server, AcceptShoppingListInviteDocument);

    expect(toastService.error).toHaveBeenCalled();
    expect(shown()).toEqual(['inv-1', 'inv-2']);
  });

  it.each([
    ['accept', AcceptShoppingListInviteDocument],
    ['decline', DeclineShoppingListInviteDocument],
  ] as const)(
    'answers nothing by id while the email is unverified: %s',
    async (answer, document) => {
      const { server, result, groceries } = await withPendingInvites(
        unchanged => unchanged,
      );
      // The gate offers verification itself.
      requireVerifiedEmail.mockReturnValueOnce(false);

      act(() => result.current[answer](groceries));

      expect(requireVerifiedEmail).toHaveBeenCalled();
      expect(alertService.alert).not.toHaveBeenCalled();
      expect(server.requestsFor(document)).toEqual([]);
    },
  );
});
