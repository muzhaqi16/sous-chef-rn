import { act } from '@testing-library/react-native';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { EnableHomeJoinLinkDocument } from '#operations/home/home.generated';
import { useHouseholdInvite } from '../useHouseholdInvite';

// Sharing the server's own link is pinned in OnboardingCompleteScreen.test.tsx.
async function linkWhenServerSends(
  joinCode: string | null,
  server = new EdgeServer(),
) {
  server.answers(EnableHomeJoinLinkDocument, {
    enableHomeJoinLink: {
      __typename: 'UpdateHomePayload',
      home: { __typename: 'Home', id: 'home-1', joinCode, joinLink: null },
    },
  });
  const { result } = renderHookOnDevice(() => useHouseholdInvite('home-1'), {
    seed: [aHome({ id: 'home-1' })],
    link: server.link,
  });
  let link: string | null = null;
  await act(async () => {
    link = await result.current.inviteLink();
  });
  return link;
}

describe('useHouseholdInvite', () => {
  it('builds the link from the code when the server sent none', async () => {
    expect(await linkWhenServerSends('XYZ789')).toBe(
      'https://app.souschef.dev/join-home/XYZ789',
    );
  });

  it('mints the link at the version of the home the device holds', async () => {
    const server = new EdgeServer();
    await linkWhenServerSends('XYZ789', server);

    expect(server.requestsFor(EnableHomeJoinLinkDocument)).toEqual([
      { input: { id: 'home-1', version: 1 } },
    ]);
  });

  it('has no link without a join code', async () => {
    expect(await linkWhenServerSends(null)).toBeNull();
  });
});
