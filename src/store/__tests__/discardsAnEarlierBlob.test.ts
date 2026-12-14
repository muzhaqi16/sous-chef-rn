import { useStore } from '#store';
import { zustandStorage } from '#store/deviceStorage';
import { STORAGE_KEY } from '#store/persistedKeys';

// Probe: zustand 5's persist, given a blob of another version and no
// `migrate`, keeps none of it. A breaking release bumps the store's version
// and starts from the defaults on that alone.
it('starts from the defaults on a blob an earlier version wrote', async () => {
  useStore.setState(useStore.getInitialState(), true);
  await zustandStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      version: useStore.persist.getOptions().version! - 1,
      state: {
        user: { id: 'user-1', email: 'cook@example.com' },
        theme: 'DARK',
        selectedHomeId: 'home-1',
      },
    }),
  );

  await useStore.persist.rehydrate();

  expect(useStore.getState()).toMatchObject({
    user: null,
    theme: useStore.getInitialState().theme,
    selectedHomeId: null,
  });
  expect(console.error).toHaveBeenCalledWith(
    expect.stringContaining("couldn't be migrated"),
  );
});
