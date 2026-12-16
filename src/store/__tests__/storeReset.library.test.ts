import { create, createStore } from 'zustand';
import { useStore } from '#store';

// In the curried form every app store is made with, and a vanilla store.
const useCount = create<{ count: number }>()(() => ({ count: 0 }));
const vanillaCount = createStore(() => ({ count: 0 }));

// The second case reads what the first left: Jest runs a file's cases in order.
describe('every store at the next test', () => {
  it('holds what this test sets', () => {
    useCount.setState({ count: 3 });
    vanillaCount.setState({ count: 3 });
    useStore.getState().setSelectedPantryId('p1');

    expect(useCount.getState().count).toBe(3);
    expect(vanillaCount.getState().count).toBe(3);
    expect(useStore.getState().selectedPantryId).toBe('p1');
  });

  it('is back at a fresh install, the persisted one hydrated', () => {
    expect(useCount.getState().count).toBe(0);
    expect(vanillaCount.getState().count).toBe(0);
    expect(useStore.getState()).toMatchObject({
      selectedPantryId: null,
      isHydrated: true,
    });
  });
});
