import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { JoinHomeByCodeDocument } from '#operations/home/home.generated';
import { aHome } from '#/test-utils/builders/home';
import {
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

// A code never undoes a removal: the person is told why, in the app's words,
// and where to turn.
it('tells a removed member to ask for an invite back', async () => {
  const server = new EdgeServer().answers(JoinHomeByCodeDocument, {
    joinHomeByCode: {
      __typename: 'ForbiddenError',
      code: ErrorCode.HomeMembershipRemoved,
      message: 'You cannot rejoin this home',
    },
  });

  const outcome = await joining(server)('ABC123');

  expect(outcome).toEqual({
    joined: false,
    body: t('errors.codes.homeMembershipRemoved'),
  });
});
