import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { CollaboratorRole } from '#graphql/generated/schemaTypes';
import { AcceptShoppingListInviteDocument } from '#features/shoppingList/graphql/collaboration.generated';
import { GetPendingListInvitesDocument } from '#features/shoppingList/hooks/usePendingListInvites.generated';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { PendingListInvites } from '../PendingListInvites';

const verified = () => true;

/** Alice's invite to Weekly groceries, and one to Party from someone unnamed. */
const twoInvites = () =>
  new EdgeServer().answers(GetPendingListInvitesDocument, {
    me: {
      __typename: 'User',
      id: 'user-1',
      pendingShoppingListInvitesConnection: {
        edges: [
          {
            node: {
              __typename: 'ShoppingListInvite',
              id: 'inv-1',
              role: CollaboratorRole.Editor,
              inviterName: 'Alice',
              shoppingList: { id: 'list-1', name: 'Weekly groceries' },
            },
          },
          {
            node: {
              __typename: 'ShoppingListInvite',
              id: 'inv-2',
              role: CollaboratorRole.Viewer,
              inviterName: null,
              shoppingList: { id: 'list-2', name: 'Party' },
            },
          },
        ],
      },
    },
  });

const renderInvites = (
  server: EdgeServer,
  onAccepted: (listId: string) => void = jest.fn(),
) =>
  renderOnDevice(
    <PendingListInvites
      onAccepted={onAccepted}
      requireVerifiedEmail={verified}
    />,
    // The list selector is a sheet, portalled outside the navigator, so no
    // stack goes around it and a navigation read throws.
    { link: server.link, ownNavigation: true },
  );

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'invitee@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
  });
});

afterEach(() => {
  useStore.setState({ user: null });
});

describe('PendingListInvites', () => {
  it('shows each invite with its sender, role, and both answers', async () => {
    const server = twoInvites();
    renderInvites(server);

    await server.answered(GetPendingListInvitesDocument);
    expect(screen.getByText('Pending Invitations')).toBeTruthy();
    expect(screen.getByText('Weekly groceries')).toBeTruthy();
    expect(screen.getByText('Alice invited you · Editor')).toBeTruthy();
    // No name to show: the sender is left out rather than guessed.
    expect(screen.getByText("You've been invited · Viewer")).toBeTruthy();
    for (const id of ['inv-1', 'inv-2']) {
      expect(
        screen.getByTestId(shoppingListTestIDs.pendingInviteAccept(id)),
      ).toHaveTextContent('Accept');
      expect(
        screen.getByTestId(shoppingListTestIDs.pendingInviteDecline(id)),
      ).toHaveTextContent('Decline');
    }
  });

  it('accepts by id and selects the list it joined', async () => {
    const server = twoInvites().answers(AcceptShoppingListInviteDocument, {
      acceptShoppingListInvite: {
        __typename: 'AcceptShoppingListInvitePayload',
        shoppingListCollaborator: { id: 'inv-1' },
        shoppingList: { id: 'list-1' },
      },
    });
    const onAccepted = jest.fn();
    const user = userEvent.setup();
    renderInvites(server, onAccepted);

    await server.answered(GetPendingListInvitesDocument);
    await user.press(
      screen.getByTestId(shoppingListTestIDs.pendingInviteAccept('inv-1')),
    );

    await server.answered(AcceptShoppingListInviteDocument);
    await act(async () => undefined);
    expect(onAccepted).toHaveBeenCalledWith('list-1');
    expect(server.requestsFor(AcceptShoppingListInviteDocument)).toEqual([
      { input: { id: 'inv-1' } },
    ]);
  });

  it('asks before declining', async () => {
    const user = userEvent.setup();
    const server = twoInvites();
    renderInvites(server);

    await server.answered(GetPendingListInvitesDocument);
    await user.press(
      screen.getByTestId(shoppingListTestIDs.pendingInviteDecline('inv-2')),
    );

    expect(alertService.alert).toHaveBeenCalledWith(
      'Decline Invitation',
      'Are you sure you want to decline this invitation to Party?',
      expect.any(Array),
    );
  });

  it('renders nothing while no invite is pending', async () => {
    const server = new EdgeServer().answers(GetPendingListInvitesDocument, {
      me: {
        __typename: 'User',
        id: 'user-1',
        pendingShoppingListInvitesConnection: { edges: [] },
      },
    });
    renderInvites(server);

    await server.answered(GetPendingListInvitesDocument);

    expect(server.requestsFor(GetPendingListInvitesDocument)).toHaveLength(1);
    expect(screen.queryByTestId(shoppingListTestIDs.pendingInvites)).toBeNull();
  });
});
