import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useOnboardingInvites } from '#features/onboarding/hooks/useOnboardingInvites';
import { GetMyPendingInvitesDocument } from '#features/onboarding/hooks/useOnboardingInvites.generated';

const SAMS_INVITE = {
  id: 'invite-1',
  role: 'MEMBER',
  inviterName: null,
  home: { id: 'home-9', name: "Sam's home" },
  inviter: { id: 'user-9', displayName: null, profile: { displayName: 'Sam' } },
} as const;

const invitesOf = (server: EdgeServer) =>
  renderHookOnDevice(() => useOnboardingInvites(), {
    seed: [anAccount({ id: 'user-1' })],
    link: server.link,
  }).result;

const answering = (invites: (typeof SAMS_INVITE)[]) =>
  new EdgeServer().answers(GetMyPendingInvitesDocument, {
    me: {
      id: 'user-1',
      pendingHomeInvitesConnection: {
        edges: invites.map(node => ({ node })),
      },
    },
  });

describe('useOnboardingInvites', () => {
  it("names each invitation's home, role and sender", async () => {
    const server = answering([SAMS_INVITE]);
    const result = invitesOf(server);
    await server.answered(GetMyPendingInvitesDocument);

    expect(result.current.invites).toEqual([
      {
        id: 'invite-1',
        homeName: "Sam's home",
        role: 'MEMBER',
        inviterName: 'Sam',
      },
    ]);
  });

  it('tells a failed read from no invitations', async () => {
    const server = answering([SAMS_INVITE]).fails(
      GetMyPendingInvitesDocument,
      new Error('network down'),
      { times: 1 },
    );
    const result = invitesOf(server);
    await server.answered(GetMyPendingInvitesDocument);

    expect(result.current.state).toBe('error');
    expect(result.current.invites).toEqual([]);

    act(() => {
      result.current.refetch();
    });
    await server.answered(GetMyPendingInvitesDocument, 2);

    expect(result.current.state).toBe('ready');
    expect(result.current.invites).toHaveLength(1);
  });

  it('reads as none when the server says so', async () => {
    const server = answering([]);
    const result = invitesOf(server);
    await server.answered(GetMyPendingInvitesDocument);

    expect(result.current.state).toBe('empty');
  });
});
