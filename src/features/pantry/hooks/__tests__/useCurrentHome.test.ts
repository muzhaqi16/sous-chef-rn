import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useCurrentHome } from '../useCurrentHome';

describe('useCurrentHome', () => {
  it('reads the selected home from the held homes', () => {
    const { result } = renderHookOnDevice(() => useCurrentHome(), {
      seed: [
        anAccount({ id: 'user-1' }),
        aHome({ id: 'home-1', name: 'Test Home' }),
      ],
    });

    expect(result.current.currentHome?.name).toBe('Test Home');
    expect(result.current.homeCount).toBe(1);
  });

  // A list the device never received is unknown, not empty.
  it('counts no homes until every home reached is held', () => {
    const { result } = renderHookOnDevice(() => useCurrentHome(), {
      seed: [anAccount({ id: 'user-1' })],
    });

    expect(result.current.homeCount).toBeNull();
  });
});
