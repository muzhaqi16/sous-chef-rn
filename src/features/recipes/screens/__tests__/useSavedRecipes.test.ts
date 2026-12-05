import { renderHook } from '@testing-library/react-native';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useDataState } from '#hooks/data/useDataState';
import { useStore } from '#store';
import {
  landRecipes,
  landSaves,
  recipeRow,
  savedRow,
} from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  holdScopes,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useSavedRecipes } from '../useSavedRecipes';

const USER = {
  id: 'user-1',
  email: 'cook@example.com',
  emailVerified: true,
  onBoarded: true,
};

/** The list and the state the Saved screen draws from it. */
const renderSaved = () =>
  renderHook(() => {
    const saved = useSavedRecipes();
    return {
      ...saved,
      state: useDataState({ ...saved, isEmpty: saved.saves.length === 0 }),
    };
  });

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({ user: USER });
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null, isOnline: true, apiReachable: null });
});

describe('useSavedRecipes', () => {
  it('lists the saves the device holds, newest first', () => {
    landSaves([
      savedRow({ recipeId: 'recipe-a', createdAt: '2026-11-01T10:00:00Z' }),
      savedRow({ recipeId: 'recipe-b', createdAt: '2026-11-03T10:00:00Z' }),
    ]);

    const { result } = renderSaved();

    expect(result.current.saves.map(save => save.recipeId)).toEqual([
      'recipe-b',
      'recipe-a',
    ]);
    expect(result.current.state).toBe('ready');
  });

  it('shows a held recipe as its row has it, over the copy the save carries', () => {
    landRecipes([recipeRow({ id: 'recipe-a', name: 'Leek soup' })]);
    landSaves([savedRow({ recipeId: 'recipe-a' })]);

    const { result } = renderSaved();

    expect(result.current.saves[0]?.recipe?.name).toBe('Leek soup');
  });

  it('lists a save of a recipe the device does not hold from its copy', () => {
    const save = savedRow({ recipeId: 'recipe-a' });
    landSaves([save]);

    const { result } = renderSaved();

    expect(result.current.saves[0]?.recipe).toEqual(save.recipe);
  });

  it('leaves out a save of a recipe the device holds as removed', () => {
    landSaves([
      savedRow({ recipeId: 'recipe-a' }),
      savedRow({ recipeId: 'recipe-b' }),
    ]);
    holdScopes(SyncScopeKind.Recipe, ['recipe-a']);

    const { result } = renderSaved();

    expect(result.current.saves.map(save => save.recipeId)).toEqual([
      'recipe-b',
    ]);
  });

  it('lists offline from the held rows', () => {
    landSaves([savedRow({ recipeId: 'recipe-a' })]);
    useStore.setState({ isOnline: false });

    const { result } = renderSaved();

    expect(result.current.saves).toHaveLength(1);
    expect(result.current.state).toBe('ready');
  });

  it('calls none saved only once the account is held', () => {
    landSaves([]);

    const { result } = renderSaved();

    expect(result.current.state).toBe('empty');
  });

  it('waits for the account online, and says offline, never none, without it', () => {
    landListRows([{ table: 'saved_recipe', row: { ...savedRow() } }]);
    const { result, rerender } = renderSaved();
    expect(result.current.saves).toEqual([]);
    expect(result.current.state).toBe('loading');

    useStore.setState({ isOnline: false });
    rerender({});

    expect(result.current.state).toBe('offline');
  });

  it('asks nothing while signed out', () => {
    useStore.setState({ user: null });

    const { result } = renderSaved();

    expect(result.current.loading).toBe(false);
    expect(result.current.skipped).toBe(true);
  });
});
