import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  AcceptHomeInviteDocument,
  DeclineHomeInviteDocument,
} from '#operations/home/home.generated';
import {
  AcceptShoppingListInviteDocument,
  DeclineShoppingListInviteDocument,
} from '#features/shoppingList/graphql/collaboration.generated';
import type { InvitationData } from '#features/notifications/types';
import { InvitationAcceptanceModal } from '../InvitationAcceptanceModal';

const homeInvitation: InvitationData = {
  type: 'HOME_INVITE',
  id: 'inv-1',
  inviterName: 'Alice',
  entityName: "Alice's Home",
  token: 'abc123',
  data: {
    kind: 'homeInvitation',
    inviterName: 'Alice',
    homeName: "Alice's Home",
  },
};

const listInvitation: InvitationData = {
  type: 'SHOPPING_LIST_INVITE',
  id: 'inv-2',
  entityName: 'Weekly Groceries',
  token: 'def456',
  data: null,
};

const ACCEPTS = {
  HOME_INVITE: AcceptHomeInviteDocument,
  SHOPPING_LIST_INVITE: AcceptShoppingListInviteDocument,
} as const;

const DECLINES = {
  HOME_INVITE: DeclineHomeInviteDocument,
  SHOPPING_LIST_INVITE: DeclineShoppingListInviteDocument,
} as const;

const joined = (server: EdgeServer) =>
  server
    .answers(AcceptHomeInviteDocument, {
      acceptHomeInvite: {
        __typename: 'AcceptHomeInvitePayload',
        membership: {
          __typename: 'Membership',
          id: 'm1',
          home: { __typename: 'Home', id: 'home-1' },
        },
        landingShoppingList: null,
      },
    })
    .answers(AcceptShoppingListInviteDocument, {
      acceptShoppingListInvite: {
        __typename: 'AcceptShoppingListInvitePayload',
      },
    })
    .answers(DeclineHomeInviteDocument, {
      declineHomeInvite: {
        __typename: 'DeclineHomeInvitePayload',
        homeInvite: { __typename: 'HomeInvite', id: 'inv-1' },
      },
    })
    .answers(DeclineShoppingListInviteDocument, {
      declineShoppingListInvite: {
        __typename: 'DeclineShoppingListInvitePayload',
      },
    });

/** The server refusing `document` with a typed error member. */
const refusing = (
  document: DocumentNode,
  field: string,
  __typename: string,
  code: string,
  message = 'no',
) =>
  new EdgeServer().answers(document, {
    [field]: { __typename, code, message },
  });

/** An account whose email address is not verified yet. */
const unverified: Seed = {
  land() {
    const { user } = useStore.getState();
    if (user) useStore.setState({ user: { ...user, isEmailVerified: false } });
  },
};

const onClose = jest.fn();
const onAccept = jest.fn();
const onReject = jest.fn();

interface Opening {
  invitation?: InvitationData | null;
  visible?: boolean;
  server?: EdgeServer;
  more?: Seed[];
}

const openInvite = ({
  invitation = homeInvitation,
  visible = true,
  server = joined(new EdgeServer()),
  more = [],
}: Opening = {}) => {
  renderOnDevice(
    <InvitationAcceptanceModal
      visible={visible}
      invitation={invitation}
      onClose={onClose}
      onAccept={onAccept}
      onReject={onReject}
    />,
    { seed: [anAccount({ id: 'user-1' }), ...more], link: server.link },
  );
  return server;
};

const accept = async (server: EdgeServer, document: DocumentNode) => {
  await userEvent.setup().press(screen.getByText('Accept'));
  await server.answered(document);
};

/** Rejects, and confirms the decline the alert asks about. */
const decline = async (server: EdgeServer, document: DocumentNode) => {
  await userEvent.setup().press(screen.getByText('Reject'));
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  await act(async () => {
    buttons?.find(button => button.style === 'destructive')?.onPress?.();
  });
  await server.answered(document);
};

const ACCEPT_FAILED = 'Failed to accept invitation. Please try again.';
const DECLINE_FAILED = 'Failed to decline invitation. Please try again.';
const WRONG_ACCOUNT = 'Signed in as a different account';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('InvitationAcceptanceModal', () => {
  it('shows a home invite: who sent it, what it opens, and its answers', () => {
    openInvite();

    expect(screen.getByText('Home invitation')).toBeTruthy();
    expect(
      screen.getByText("Alice invited you to join Alice's Home"),
    ).toBeTruthy();
    expect(screen.getByText("Alice's Home")).toBeTruthy();
    expect(screen.getByText('Invited by Alice')).toBeTruthy();
    expect(screen.getByText('Accept')).toBeTruthy();
    expect(screen.getByText('Reject')).toBeTruthy();
  });

  it('shows a list invite with no inviter named', () => {
    openInvite({ invitation: listInvitation });

    expect(screen.getByText('Shopping list invitation')).toBeTruthy();
    expect(
      screen.getByText(
        'You have an invitation to collaborate on a shopping list',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Weekly Groceries')).toBeTruthy();
    expect(screen.queryByText(/Invited by/)).toBeNull();
  });

  it.each([
    ['while closed', { visible: false }],
    ['with no invite', { invitation: null }],
  ])('shows nothing %s', (_, opening) => {
    openInvite(opening);

    expect(screen.queryByText('Home invitation')).toBeNull();
  });

  // The API discloses the token once, to the inviter, so a surface without
  // one can never redeem: it says where the invite lives instead.
  it('offers no answer for an invite whose token it does not hold', () => {
    openInvite({ invitation: { ...listInvitation, token: undefined } });

    expect(screen.queryByText('Accept')).toBeNull();
    expect(screen.queryByText('Reject')).toBeNull();
    expect(
      screen.getByText(
        'Open this invitation from its notification, or the email we sent you, to accept it.',
      ),
    ).toBeTruthy();
  });

  it.each([
    ['a home invite', homeInvitation],
    ['a list invite', listInvitation],
  ])('accepts %s with its token, then closes', async (_, invitation) => {
    const server = openInvite({ invitation });

    await accept(server, ACCEPTS[invitation.type]);

    expect(server.requestsFor(ACCEPTS[invitation.type])).toEqual([
      { input: { token: invitation.token } },
    ]);
    expect(onAccept).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('reports an invitee mismatch as a wrong-account state', async () => {
    const server = openInvite({
      server: refusing(
        AcceptHomeInviteDocument,
        'acceptHomeInvite',
        'ForbiddenError',
        'FORBIDDEN',
        'Invite belongs to another account',
      ),
    });

    await accept(server, AcceptHomeInviteDocument);

    expect(alertService.alert).toHaveBeenCalledWith(
      WRONG_ACCOUNT,
      'This invitation was sent to someone else. Sign in with the invited account to accept it.',
    );
    // The invite stays PENDING server-side, so nothing is accepted and no
    // generic failure is reported over the explanation.
    expect(onAccept).not.toHaveBeenCalled();
    expect(toastService.error).not.toHaveBeenCalled();
  });

  // A refusal member resolves as data, so one that reaches no branch would
  // leave the modal open with the spinner stopped and nothing said.
  it.each([
    [
      'a home gone',
      homeInvitation,
      'acceptHomeInvite',
      'NotFoundError',
      'NOT_FOUND',
    ],
    [
      'a home already joined',
      homeInvitation,
      'acceptHomeInvite',
      'ConflictError',
      'CONFLICT',
    ],
    [
      'an invalid home invite',
      homeInvitation,
      'acceptHomeInvite',
      'ValidationError',
      'VALIDATION_FAILED',
    ],
    [
      'a list already joined',
      listInvitation,
      'acceptShoppingListInvite',
      'ConflictError',
      'CONFLICT',
    ],
  ])(
    'reports an accept refused as %s, accepting nothing',
    async (_, invitation, field, typename, code) => {
      const document = ACCEPTS[invitation.type];
      const server = openInvite({
        invitation,
        server: refusing(document, field, typename, code),
      });

      await accept(server, document);

      expect(toastService.error).toHaveBeenCalled();
      expect(alertService.alert).not.toHaveBeenCalledWith(
        WRONG_ACCOUNT,
        expect.anything(),
      );
      expect(onAccept).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    },
  );

  // The server's message is unlocalizable English by construction.
  it.each([
    ['a home invite', homeInvitation, 'Invalid invite token'],
    ['a home invite, with no message', homeInvitation, ''],
    ['a list invite', listInvitation, 'Server error'],
  ])(
    "reports a failed accept of %s in the app's own words",
    async (_, invitation, serverMessage) => {
      const document = ACCEPTS[invitation.type];
      const server = openInvite({
        invitation,
        server: new EdgeServer().fails(document, new Error(serverMessage)),
      });

      await accept(server, document);

      expect(toastService.error).toHaveBeenCalledWith(ACCEPT_FAILED);
      expect(toastService.error).not.toHaveBeenCalledWith(serverMessage);
      expect(onClose).toHaveBeenCalled();
    },
  );

  it('tells a throttled accept how long to wait, not that accepting failed', async () => {
    const server = openInvite({
      server: new EdgeServer().fails(
        AcceptHomeInviteDocument,
        aRefusal('OPERATION_RATE_LIMITED', { retryAfter: 600 }),
      ),
    });

    await accept(server, AcceptHomeInviteDocument);

    expect(toastService.error).toHaveBeenCalledWith(
      'Too many requests. Please try again in 10 minutes.',
    );
    expect(onAccept).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it.each([
    ['a home invite', homeInvitation],
    ['a list invite', listInvitation],
  ])(
    'declines %s with its token once the person confirms',
    async (_, invitation) => {
      const server = openInvite({ invitation });

      await decline(server, DECLINES[invitation.type]);

      expect(alertService.alert).toHaveBeenCalledWith(
        'Decline invitation',
        expect.stringContaining(invitation.entityName),
        expect.any(Array),
      );
      expect(server.requestsFor(DECLINES[invitation.type])).toEqual([
        { input: { token: invitation.token } },
      ]);
      expect(onReject).toHaveBeenCalled();
    },
  );

  it.each([
    ['a home invite', homeInvitation, 'Token expired'],
    ['a home invite, with no message', homeInvitation, ''],
    ['a list invite', listInvitation, 'Server error'],
  ])(
    "reports a failed decline of %s in the app's own words",
    async (_, invitation, serverMessage) => {
      const document = DECLINES[invitation.type];
      const server = openInvite({
        invitation,
        server: new EdgeServer().fails(document, new Error(serverMessage)),
      });

      await decline(server, document);

      expect(toastService.error).toHaveBeenCalledWith(DECLINE_FAILED);
      expect(toastService.error).not.toHaveBeenCalledWith(serverMessage);
    },
  );

  it('does not report a refused decline as declined', async () => {
    const server = openInvite({
      server: refusing(
        DeclineHomeInviteDocument,
        'declineHomeInvite',
        'NotFoundError',
        'NOT_FOUND',
        'gone',
      ),
    });

    await decline(server, DeclineHomeInviteDocument);

    expect(toastService.error).toHaveBeenCalled();
    expect(toastService.success).not.toHaveBeenCalled();
    expect(onReject).not.toHaveBeenCalled();
  });

  it.each([
    ['a home invite', homeInvitation],
    ['a list invite', listInvitation],
  ])(
    'offers an unverified account verification instead of accepting %s',
    async (_, invitation) => {
      const server = openInvite({ invitation, more: [unverified] });

      await userEvent.setup().press(screen.getByText('Accept'));

      expect(alertService.alert).toHaveBeenCalledWith(
        'Verify your email first',
        expect.any(String),
        expect.arrayContaining([
          expect.objectContaining({ text: 'Verify now' }),
        ]),
      );
      expect(server.requestsFor(ACCEPTS[invitation.type])).toEqual([]);
      expect(onAccept).not.toHaveBeenCalled();
      // The invite stays open behind the gate, still pending.
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByText('Accept')).toBeTruthy();
    },
  );
});
