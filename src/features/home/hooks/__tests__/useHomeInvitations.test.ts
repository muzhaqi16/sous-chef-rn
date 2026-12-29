import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn, type TranslationKey } from '#i18n';
import {
  InviteToHomeDocument,
  JoinHomeByCodeDocument,
  ShareLinkPreviewDocument,
} from '#operations/home/home.generated';
import type { MembershipRole } from '#entities/home/domain/home';
import { alertService } from '#services/alertService';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useHomeInvitations } from '../useHomeInvitations';

const t = translateIn('home');

type Invitations = ReturnType<typeof useHomeInvitations>;

/** The invitations of a person with no home yet, the server at the network's edge. */
function invitations(server: EdgeServer) {
  const setSelectedHomeId = jest.fn();
  const { result } = renderHookOnDevice(
    () =>
      useHomeInvitations({
        homes: [],
        refetch: () => Promise.resolve(),
        setSelectedHomeId,
      }),
    { link: server.link },
  );
  /** Runs `action` on what the hook returns, and answers what it resolved to. */
  const run = async <T>(action: (api: Invitations) => Promise<T>) => {
    let outcome: T | undefined;
    await act(async () => {
      outcome = await action(result.current);
    });
    return outcome;
  };
  return { result, run, setSelectedHomeId };
}

beforeEach(() => jest.mocked(alertService.alert).mockClear());

describe('inviting someone', () => {
  const invited = () =>
    new EdgeServer().answers(InviteToHomeDocument, {
      inviteToHome: {
        __typename: 'InviteToHomePayload',
        homeInvite: { id: 'invite-1', home: { id: 'home-1' } },
      },
    });

  it.each<[string, MembershipRole | undefined, MembershipRole]>([
    ['as a member by default', undefined, 'MEMBER'],
    ['in the role given', 'ADMIN', 'ADMIN'],
  ])('sends the trimmed email %s', async (_, role, sent) => {
    const server = invited();
    const { run } = invitations(server);

    const refusal = await run(api =>
      api.inviteUserToHome('home-1', '  user@example.com  ', role),
    );

    expect(refusal).toBeNull();
    expect(server.requestsFor(InviteToHomeDocument)).toEqual([
      { input: { homeId: 'home-1', email: 'user@example.com', role: sent } },
    ]);
  });

  // Copy for the modal, which keeps itself open; never the server's prose,
  // and no native alert over the modal. Only someone who manages the home
  // brings a removed member back, so the inviter hears about the invitee.
  it.each<[ErrorCode, TranslationKey<'home'>]>([
    [ErrorCode.Forbidden, 'errors.codes.forbidden'],
    [ErrorCode.HomeMembershipRemoved, 'inviteUser.inviteeRemoved'],
    [ErrorCode.HomeMembershipSuspended, 'inviteUser.inviteeSuspended'],
  ])('hands a %s refusal back as the modal’s copy', async (code, copy) => {
    const server = new EdgeServer().answers(InviteToHomeDocument, {
      inviteToHome: { __typename: 'ForbiddenError', code, message: 'refused' },
    });
    const { run } = invitations(server);

    const refusal = await run(api =>
      api.inviteUserToHome('home-1', 'someone@example.com'),
    );

    expect(refusal).toBe(t(copy));
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  // The server's two CONFLICT messages share one sentence of the app's.
  it('says an address already in the home, or declined lately, in the app’s own words', async () => {
    const server = new EdgeServer().answers(InviteToHomeDocument, {
      inviteToHome: {
        __typename: 'ConflictError',
        code: ErrorCode.Conflict,
        message: 'User already invited',
      },
    });
    const { run } = invitations(server);

    const refusal = await run(api =>
      api.inviteUserToHome('home-1', 'someone@example.com'),
    );

    expect(refusal).toBe(t('inviteUser.inviteeAlreadyIn'));
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});

describe('joining by code', () => {
  it('joins with the trimmed code, and selects the home when it is the first', async () => {
    const server = new EdgeServer().answers(JoinHomeByCodeDocument, {
      joinHomeByCode: {
        __typename: 'JoinHomeByCodePayload',
        membership: { id: 'member-1', home: { id: 'home-1' } },
      },
    });
    const { run, setSelectedHomeId } = invitations(server);

    const joined = await run(api => api.joinHomeByCode('  ABC123  '));

    expect(joined).toBe(true);
    expect(server.requestsFor(JoinHomeByCodeDocument)).toEqual([
      { input: { joinCode: 'ABC123' } },
    ]);
    expect(setSelectedHomeId).toHaveBeenCalledWith('home-1');
  });

  it('says once why a refused code did not join, in the app’s own words', async () => {
    const server = new EdgeServer().answers(JoinHomeByCodeDocument, {
      joinHomeByCode: {
        __typename: 'NotFoundError',
        message: 'Home not found for join code',
      },
    });
    const { run } = invitations(server);

    const joined = await run(api => api.joinHomeByCode('ABC123'));

    expect(joined).toBe(false);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'Home not found for join code',
    );
  });
});

describe('previewing a code', () => {
  it('asks nothing for a blank code', async () => {
    const server = new EdgeServer();
    const { run } = invitations(server);

    expect(await run(api => api.previewHomeByCode('  '))).toBeNull();
    expect(server.received).toEqual([]);
  });

  it("previews the home a trimmed code names, and no list's", async () => {
    const server = new EdgeServer().answersFrom(
      ShareLinkPreviewDocument,
      ({ code }) => ({
        shareLinkPreview:
          code === 'XYZ789'
            ? {
                targetType: 'HOME_JOIN',
                name: 'Test Home',
                memberCount: 2,
                homeId: 'home-1',
                isAlreadyMember: false,
              }
            : { targetType: 'LIST_JOIN', name: 'Groceries' },
      }),
    );
    const { result, run } = invitations(server);

    const home = await run(api => api.previewHomeByCode('  XYZ789  '));
    const list = await run(api => api.previewHomeByCode('LIST42'));

    expect(home).toEqual({
      targetType: 'HOME_JOIN',
      name: 'Test Home',
      memberCount: 2,
      homeId: 'home-1',
      isAlreadyMember: false,
    });
    expect(list).toBeNull();
    expect(result.current.previewHome).toBeNull();
  });

  it('says a failed lookup, and previews nothing', async () => {
    const server = new EdgeServer().fails(
      ShareLinkPreviewDocument,
      new Error('network down'),
    );
    const { run } = invitations(server);

    expect(await run(api => api.previewHomeByCode('ABC123'))).toBeNull();
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});
