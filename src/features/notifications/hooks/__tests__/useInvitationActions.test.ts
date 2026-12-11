import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  AcceptHomeInviteDocument,
  DeclineHomeInviteDocument,
} from '#operations/home/home.generated';
import { GetMyPendingInvitesDocument } from '#features/onboarding/screens/useOnboardingInvites.generated';
import { useOnboardingInvites } from '#features/onboarding/screens/useOnboardingInvites';
import type { InvitationData } from '#features/notifications/types';
import { useInvitationActions } from '../useInvitationActions';

const USER_ID = 'user-1';
const TOKEN = 'invite-token';

const invitation: InvitationData = {
  type: 'HOME_INVITE',
  id: 'inv-1',
  entityName: "Alice's Home",
  token: TOKEN,
  data: null,
};

interface Refusal {
  __typename: 'ConflictError' | 'ForbiddenError';
  code: 'CONFLICT' | 'FORBIDDEN' | 'HOME_MEMBER_LIMIT_REACHED';
  message: string;
}

const refusal = (
  __typename: Refusal['__typename'],
  code: Refusal['code'],
): Refusal => ({ __typename, code, message: 'Refused.' });

/** Each answer to an invite, and the server refusing it. */
const ANSWERS = [
  {
    answer: 'an accept',
    action: 'acceptHome',
    document: AcceptHomeInviteDocument,
    refuses: (server: EdgeServer, refused: Refusal) =>
      server.answers(AcceptHomeInviteDocument, { acceptHomeInvite: refused }),
  },
  {
    answer: 'a decline',
    action: 'declineHome',
    document: DeclineHomeInviteDocument,
    refuses: (server: EdgeServer, refused: Refusal) =>
      server.answers(DeclineHomeInviteDocument, { declineHomeInvite: refused }),
  },
] as const;

/** The person's two pending invites, `inv-1` first, as the setup screen reads them. */
async function withPendingInvites(server: EdgeServer) {
  server.answers(GetMyPendingInvitesDocument, {
    me: {
      __typename: 'User',
      id: USER_ID,
      pendingHomeInvitesConnection: {
        edges: [
          { node: { __typename: 'HomeInvite', id: 'inv-1' } },
          { node: { __typename: 'HomeInvite', id: 'inv-2' } },
        ],
      },
    },
  });
  const { result } = renderHookOnDevice(
    () => ({
      pending: useOnboardingInvites().invites.map(invite => invite.id),
      actions: useInvitationActions(invitation, USER_ID),
    }),
    { seed: [anAccount({ id: USER_ID })], link: server.link },
  );
  await server.answered(GetMyPendingInvitesDocument);
  expect(result.current.pending).toEqual(['inv-1', 'inv-2']);
  return result;
}

describe('useInvitationActions: a home invite the server refuses', () => {
  it.each(ANSWERS)(
    'drops an invite $answer finds already spent',
    async ({ action, document, refuses }) => {
      const server = new EdgeServer();
      refuses(server, refusal('ConflictError', 'CONFLICT'));
      const result = await withPendingInvites(server);

      const outcome = await act(() => result.current.actions[action](TOKEN));

      expect(server.requestsFor(document)).toEqual([
        { input: { token: TOKEN } },
      ]);
      expect(outcome).toEqual({
        status: 'failed',
        failure: expect.objectContaining({ code: 'CONFLICT' }),
      });
      expect(result.current.pending).toEqual(['inv-2']);
    },
  );

  // Signed in as somebody else: the invite is still there for its invitee.
  it.each(ANSWERS)(
    'keeps an invite pending when $answer is forbidden',
    async ({ action, refuses }) => {
      const server = new EdgeServer();
      refuses(server, refusal('ForbiddenError', 'FORBIDDEN'));
      const result = await withPendingInvites(server);

      await act(() => result.current.actions[action](TOKEN));

      expect(result.current.pending).toEqual(['inv-1', 'inv-2']);
    },
  );

  // The API refuses a seat in a full home as a ConflictError member coded
  // HOME_MEMBER_LIMIT_REACHED and rolls the accept back, so the invite is
  // still PENDING and can be accepted once a member leaves.
  it('keeps an invite pending when the home is full', async () => {
    const server = new EdgeServer().answers(AcceptHomeInviteDocument, {
      acceptHomeInvite: refusal('ConflictError', 'HOME_MEMBER_LIMIT_REACHED'),
    });
    const result = await withPendingInvites(server);

    const outcome = await act(() => result.current.actions.acceptHome(TOKEN));

    expect(outcome).toEqual({
      status: 'failed',
      failure: expect.objectContaining({
        code: 'HOME_MEMBER_LIMIT_REACHED',
        body: 'This home has reached its member limit',
      }),
    });
    expect(result.current.pending).toEqual(['inv-1', 'inv-2']);
  });
});

// The accept-invite screen answers a link this way: no notification, only the
// token, and the home it joins must still reach the homes list.
describe('useInvitationActions: a home invite answered by link alone', () => {
  it('answers the home it joined', async () => {
    const server = new EdgeServer().answers(AcceptHomeInviteDocument, {
      acceptHomeInvite: {
        __typename: 'AcceptHomeInvitePayload',
        membership: {
          __typename: 'Membership',
          home: { __typename: 'Home', id: 'home-9' },
        },
        landingShoppingList: null,
      },
    });
    const { result } = renderHookOnDevice(
      () => useInvitationActions(null, USER_ID),
      { seed: [anAccount({ id: USER_ID })], link: server.link },
    );

    const outcome = await act(() => result.current.acceptHome(TOKEN));

    expect(outcome).toEqual({ status: 'done', acceptedHomeId: 'home-9' });
  });
});
