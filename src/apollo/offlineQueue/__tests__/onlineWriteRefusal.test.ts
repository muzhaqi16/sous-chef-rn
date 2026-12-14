import { act } from '@testing-library/react-native';
import { useApolloClient } from '@apollo/client/react';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { apiReachabilityBreaker } from '#apollo/links/apiReachabilityBreaker';
import { LeaveHomeDocument } from '#operations/home/home.generated';
import { errorService } from '#services/errorService';
import { useStore } from '#store';

/** Leaves home-1 through the app's own links, with the device as `network` says. */
async function leaveHome(network: {
  isOnline: boolean;
  apiReachable: boolean | null;
}) {
  const server = new EdgeServer().answers(LeaveHomeDocument, {
    leaveHome: { __typename: 'LeaveHomePayload' },
  });
  const { result } = renderHookOnDevice(() => useApolloClient(), {
    seed: [anAccount({ id: 'user-1' })],
    link: server.link,
    realLinks: true,
  });
  act(() => {
    useStore.setState(network);
  });
  let answer: Awaited<ReturnType<typeof result.current.mutate>> | undefined;
  await act(async () => {
    answer = await result.current.mutate({
      mutation: LeaveHomeDocument,
      variables: { input: { id: 'home-1' } },
    });
  });
  return { server, answer };
}

let checkNow: jest.SpyInstance;

beforeEach(() => {
  checkNow = jest
    .spyOn(apiReachabilityBreaker, 'checkNow')
    .mockImplementation(() => undefined);
});

afterEach(() => {
  checkNow.mockRestore();
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('a write that needs the server', () => {
  it.each([
    ['offline', { isOnline: false, apiReachable: null }],
    [
      'with the API down on working Wi-Fi',
      { isOnline: true, apiReachable: false },
    ],
  ])(
    'is refused %s, unsent, and the probe asked to check now',
    async (_label, network) => {
      const { server, answer } = await leaveHome(network);

      expect(server.received).toEqual([]);
      expect(answer?.data).toBeUndefined();
      expect(errorService.codeOf(answer?.error)).toBe('NEEDS_CONNECTION');
      expect(checkNow).toHaveBeenCalledTimes(1);
    },
  );

  it('is sent when the API is reachable', async () => {
    const { server } = await leaveHome({ isOnline: true, apiReachable: true });

    expect(server.requestsFor(LeaveHomeDocument)).toEqual([
      { input: { id: 'home-1' } },
    ]);
    expect(checkNow).not.toHaveBeenCalled();
  });
});
