import { useStore } from '#store';
import { zustandStorage } from '#store/deviceStorage';
import { STORAGE_KEY } from '#store/persistedKeys';

// A breaking release bumps the store's version and starts from the defaults
// on that alone: its `migrate` keeps none of an earlier blob.
it('starts from the defaults on a blob an earlier version wrote', async () => {
  useStore.setState(useStore.getInitialState(), true);
  await zustandStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      version: useStore.persist.getOptions().version! - 1,
      state: {
        user: { id: 'user-1', email: 'cook@example.com' },
        selectedHomeId: 'home-1',
      },
    }),
  );

  await useStore.persist.rehydrate();

  expect(useStore.getState()).toMatchObject({
    user: null,
    selectedHomeId: null,
  });
});
