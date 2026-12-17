import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, type PantrySeed } from '#/test-utils/builders/pantry';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { useCurrentPantry } from '../useCurrentPantry';

/** The pantry each render resolved to, so a frame showing none is seen. */
let resolved: (string | null)[] = [];

/** The current pantry over a home holding these pantries, or over no home. */
function renderCurrent(
  pantries: readonly PantrySeed[] | null,
  homeName = 'Home',
) {
  return renderHookOnDevice(
    () => {
      const current = useCurrentPantry();
      resolved.push(current.pantry?.id ?? null);
      return current;
    },
    {
      seed: pantries
        ? [
            anAccount(),
            aHome({
              id: 'home-1',
              name: homeName,
              pantries: pantries.map(({ id }) => id),
            }),
            ...pantries.map(pantry => aPantry({ ...pantry, homeId: 'home-1' })),
          ]
        : [anAccount()],
    },
  );
}

beforeEach(() => {
  resolved = [];
  useStore.setState({
    selectedHomeId: null,
    selectedPantryId: null,
    isHomeSelectionReady: false,
  });
});

describe('useCurrentPantry', () => {
  it('is not ready while the home selection is not', () => {
    const { result } = renderCurrent(null);

    expect(result.current.isReady).toBe(false);
    expect(result.current.pantry).toBeNull();
    expect(result.current.pantries).toEqual([]);
    expect(result.current.currentHome).toBeNull();
    expect(result.current.selectedHomeId).toBeNull();
  });

  it('is the selected pantry', () => {
    const { result } = renderCurrent([
      { id: 'pantry-1', name: 'Main Pantry', isDefault: true },
      { id: 'pantry-2', name: 'Garage Pantry', selected: true },
    ]);

    expect(result.current.isReady).toBe(true);
    expect(result.current.pantry).toEqual(
      expect.objectContaining({ id: 'pantry-2', name: 'Garage Pantry' }),
    );
  });

  it('falls back to the default pantry when the selected one is not held, from the first frame', () => {
    useStore.setState({ selectedPantryId: 'nonexistent' });
    const { result } = renderCurrent([
      { id: 'pantry-1', name: 'Garage' },
      { id: 'pantry-2', name: 'Default', isDefault: true },
    ]);

    expect(result.current.pantry).toEqual(
      expect.objectContaining({ id: 'pantry-2', name: 'Default' }),
    );
    expect(resolved).not.toContain(null);
  });

  it('falls back to the first pantry when none is the default', () => {
    const { result } = renderCurrent([
      { id: 'pantry-1', name: 'First' },
      { id: 'pantry-2', name: 'Second' },
    ]);

    expect(result.current.pantry).toEqual(
      expect.objectContaining({ id: 'pantry-1' }),
    );
  });

  it('stands in for the selected pantry while its home is not held', () => {
    useStore.setState({
      isHomeSelectionReady: true,
      selectedHomeId: 'home-1',
      selectedPantryId: 'pantry-1',
    });
    const { result } = renderCurrent(null);

    expect(result.current.pantry).toEqual({
      id: 'pantry-1',
      name: 'Pantry',
      isDefault: false,
    });
  });

  it('is none when the home has no pantry', () => {
    const { result } = renderCurrent([]);

    expect(result.current.pantry).toBeNull();
  });

  it('is none, and clears the selection, when the selected pantry is gone', () => {
    useStore.setState({ selectedPantryId: 'deleted-pantry' });
    const { result } = renderCurrent([]);

    expect(result.current.pantry).toBeNull();
    expect(result.current.noPantry).toBe(true);
    expect(useStore.getState().selectedPantryId).toBeNull();
  });

  it('waits, keeping the selection, while the home’s pantries are still to be read', () => {
    useStore.setState({ selectedPantryId: 'pantry-2' });
    const { result } = renderHookOnDevice(() => useCurrentPantry(), {
      seed: [
        anAccount(),
        aHome({
          id: 'home-1',
          pantries: ['pantry-1', 'pantry-2'],
          pantriesRead: false,
        }),
      ],
    });

    expect(result.current).toMatchObject({
      pantry: null,
      noPantry: false,
      pantriesUnheld: true,
      pantriesLoading: true,
    });
    expect(useStore.getState().selectedPantryId).toBe('pantry-2');
  });

  it("lists the current home's pantries", () => {
    const { result } = renderCurrent([
      { id: 'p-1', name: 'Pantry 1', isDefault: true },
      { id: 'p-2', name: 'Pantry 2' },
    ]);

    expect(result.current.pantries.map(({ id }) => id)).toEqual(['p-1', 'p-2']);
  });

  it('names the current home', () => {
    const { result } = renderCurrent([], 'Test Home');

    expect(result.current.currentHome).toEqual(
      expect.objectContaining({ id: 'home-1', name: 'Test Home' }),
    );
  });

  it('switches to the pantry it is told to', () => {
    const { result } = renderCurrent([
      { id: 'p-1', name: 'Pantry 1', isDefault: true },
      { id: 'p-2', name: 'Pantry 2' },
    ]);

    act(() => result.current.setSelectedPantryId('p-2'));

    expect(result.current.pantry).toEqual(
      expect.objectContaining({ id: 'p-2' }),
    );
  });
});
