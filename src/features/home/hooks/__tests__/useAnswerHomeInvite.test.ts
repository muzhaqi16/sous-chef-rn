import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { AcceptHomeInviteDocument } from '#operations/home/home.generated';
import { useAnswerHomeInvite } from '../useAnswerHomeInvite';

describe('useAnswerHomeInvite', () => {
  // The accept-invite screen answers a link this way: no pending record is
  // named, and the home it joins must still reach the homes list.
  it('answers the home a link joined', async () => {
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
    const { result } = renderHookOnDevice(() => useAnswerHomeInvite(), {
      seed: [anAccount({ id: 'user-1' })],
      link: server.link,
    });

    const answer = await act(() =>
      result.current.acceptHomeInvite({ token: 'invite-token' }),
    );

    expect(answer).toEqual({ status: 'done', homeId: 'home-9' });
  });
});
