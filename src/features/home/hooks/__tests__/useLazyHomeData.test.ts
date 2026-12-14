import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useLazyHomeData } from '../useLazyHomeData';

describe('useLazyHomeData', () => {
  it('reads the held homes only once they are asked for', () => {
    const { result } = renderHookOnDevice(() => useLazyHomeData(), {
      seed: [
        anAccount({ id: 'user-1' }),
        aHome({ id: 'home-1', name: 'Flat' }),
      ],
    });

    expect(result.current.isLoaded).toBe(false);
    expect(result.current.homes).toEqual([]);

    act(() => result.current.fetchHomeData());

    expect(result.current.isLoaded).toBe(true);
    expect(result.current.homes.map(home => home.name)).toEqual(['Flat']);
    expect(result.current.state).toBe('ready');
  });
});
