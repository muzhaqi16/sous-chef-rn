import { act } from '@testing-library/react-native';
import { useStore } from '#store';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { useLazyHomeData } from '../useLazyHomeData';

holdListsInReplica();

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'member@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    isOnline: true,
    apiReachable: true,
  });
  holdHomes([{ id: 'home-1', name: 'Flat' }]);
});

describe('useLazyHomeData', () => {
  it('reads nothing until the homes are requested', () => {
    const { result } = renderHookWithApollo(() => useLazyHomeData());

    expect(result.current.isLoaded).toBe(false);
    expect(result.current.homes).toEqual([]);
  });

  it('reads the held homes once requested', () => {
    const { result } = renderHookWithApollo(() => useLazyHomeData());

    act(() => result.current.fetchHomeData());

    expect(result.current.isLoaded).toBe(true);
    expect(result.current.homes.map(home => home.id)).toEqual(['home-1']);
    expect(result.current.state).toBe('ready');
  });
});
