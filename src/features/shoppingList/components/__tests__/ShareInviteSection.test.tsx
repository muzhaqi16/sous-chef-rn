import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { AddCollaboratorDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { CollaboratorRole } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { ShareInviteSection } from '../ShareInviteSection';
import { INVITE_ROLES } from '../collaboratorRoles';

const EMAIL = 'friend@example.com';

/** The server takes an invite. */
const sent = () =>
  new EdgeServer().answers(AddCollaboratorDocument, {
    inviteToShoppingList: {
      __typename: 'InviteToShoppingListPayload',
      collaborator: { id: 'c-1' },
    },
  });

const renderSection = (
  server: EdgeServer,
  roles: readonly CollaboratorRole[] = INVITE_ROLES,
) =>
  renderOnDevice(<ShareInviteSection listId="list-1" roles={roles} />, {
    link: server.link,
  });

const sendInvite = async () => {
  const user = userEvent.setup();
  await user.type(screen.getByPlaceholderText('e.g. john@example.com'), EMAIL);
  await user.press(screen.getByLabelText('Invite Members'));
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => jest.clearAllMocks());

describe('ShareInviteSection', () => {
  it('tells a throttled invite how long to wait, not that sending failed', async () => {
    const server = new EdgeServer().fails(AddCollaboratorDocument, [
      {
        message: 'Too many requests',
        extensions: { code: 'OPERATION_RATE_LIMITED', retryAfter: 600 },
      },
    ]);
    renderSection(server);

    await sendInvite();

    await drainTimers();
    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'Too many requests. Please try again in 10 minutes.',
    );
    expect(server.requestsFor(AddCollaboratorDocument)).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          email: EMAIL,
          role: CollaboratorRole.Contributor,
        },
      },
    ]);
    expect(screen.getByDisplayValue(EMAIL)).toBeTruthy();
  });

  it('clears the address once the invite is sent, saying nothing', async () => {
    renderSection(sent());

    await sendInvite();

    await drainTimers();
    expect(screen.queryByDisplayValue(EMAIL)).toBeNull();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  // A collaborator below the role they would confer is refused by the API,
  // so the section offers only the roles it is given.
  it('offers only the roles it is given, starting from the first', async () => {
    const server = sent();
    renderSection(server, [CollaboratorRole.Viewer, CollaboratorRole.Shopper]);

    expect(screen.queryByText('Editor')).toBeNull();
    await sendInvite();

    await drainTimers();
    expect(server.requestsFor(AddCollaboratorDocument)).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          email: EMAIL,
          role: CollaboratorRole.Viewer,
        },
      },
    ]);
  });
});
