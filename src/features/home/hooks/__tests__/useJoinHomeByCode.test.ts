import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { JoinHomeByCodeDocument } from '#operations/home/home.generated';
import { aHome } from '#/test-utils/builders/home';
import {
  type AnswerOf,
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useJoinHomeByCode } from '../useJoinHomeByCode';

const t = translateIn('home');

/** Joining by code, with the server at the network's edge; home-2 is held. */
function joining(server: EdgeServer) {
  const { result } = renderHookOnDevice(
    () => useJoinHomeByCode({ code: '', skip: true }),
    { seed: [aHome({ id: 'home-2' })], link: server.link },
  );
  return async (code: string, landingListId?: string) => {
    let outcome: Awaited<ReturnType<typeof result.current.joinHome>> | null =
      null;
    await act(async () => {
      outcome = await result.current.joinHome(code, landingListId);
    });
    return outcome;
  };
}

it('sends the list a join link names, and answers the home and list the server opens', async () => {
  const server = new EdgeServer().answers(JoinHomeByCodeDocument, {
    joinHomeByCode: {
      __typename: 'JoinHomeByCodePayload',
      membership: { id: 'member-2', home: { id: 'home-2' } },
      landingShoppingList: { id: 'list-7' },
    },
  });

  const outcome = await joining(server)('ABCD', 'list-7');

  expect(server.requestsFor(JoinHomeByCodeDocument)).toEqual([
    { input: { joinCode: 'ABCD', landingShoppingListId: 'list-7' } },
  ]);
  expect(outcome).toEqual({
    joined: true,
    homeId: 'home-2',
    homeKnown: true,
    landingListId: 'list-7',
  });
});

// A code never undoes a removal, and one is refused to a member or while the
// home takes nobody new.
it.each<{
  who: string;
  refusal: AnswerOf<typeof JoinHomeByCodeDocument>['joinHomeByCode'];
  body: string;
}>([
  {
    who: 'a removed member to ask for an invite back',
    refusal: {
      __typename: 'ForbiddenError',
      code: ErrorCode.HomeMembershipRemoved,
      message: 'You cannot rejoin this home',
    },
    body: t('errors.codes.homeMembershipRemoved'),
  },
  {
    who: 'someone the home does not take why it may not',
    refusal: {
      __typename: 'ConflictError',
      code: ErrorCode.Conflict,
      message: 'This home is not accepting new members',
    },
    body: t('joinHome.joinConflict'),
  },
])('tells $who', async ({ refusal, body }) => {
  const server = new EdgeServer().answers(JoinHomeByCodeDocument, {
    joinHomeByCode: refusal,
  });

  expect(await joining(server)('ABC123')).toEqual({ joined: false, body });
});
