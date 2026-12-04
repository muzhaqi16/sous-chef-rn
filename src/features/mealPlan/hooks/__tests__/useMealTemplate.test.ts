import { act } from '@testing-library/react-native';
import {
  renderHookWithApollo,
  seedCache,
} from '#/test-utils/apolloMockProvider';
import {
  landTemplates,
  templateDinner,
  templateRow,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { PlannedRecipe_RecipeFragmentDoc } from '#features/mealPlan/hooks/usePlannedRecipe.generated';
import { useStore } from '#store';
import { useMealTemplate } from '../useMealTemplate';
import { useMealTemplateForEdit } from '../useMealTemplateForEdit';

const meal = (id: string, dayOffset: number) =>
  templateDinner({
    id,
    templateId: 't1',
    dayOffset,
    customMealName: `Meal ${id}`,
    recipe: null,
  });

/** The template and two meals on different days, held as the feed holds them. */
const landTemplate = () =>
  landTemplates([templateRow({ id: 't1' })], [meal('i1', 0), meal('i2', 1)]);

const daysOf = (groups: { dayOffset: number; items: { id: string }[] }[]) =>
  groups.map(g => [g.dayOffset, g.items.map(i => i.id)]);

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ apiReachable: true });
});

describe('useMealTemplate', () => {
  it('groups the meals by day', () => {
    landTemplate();
    const { result } = renderHookWithApollo(() => useMealTemplate('t1'));

    expect(daysOf(result.current.groupedByDay)).toEqual([
      [0, ['i1']],
      [1, ['i2']],
    ]);
    expect(result.current.hasResult).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it('is loading while the feed can still bring the template', () => {
    const { result } = renderHookWithApollo(() => useMealTemplate('t1'));

    expect(result.current.loading).toBe(true);
    expect(result.current.hasResult).toBe(false);
  });

  it('is not loading offline, where the template cannot come', () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderHookWithApollo(() => useMealTemplate('t1'));

    expect(result.current.loading).toBe(false);
  });

  it('names a meal from its recipe card once one is held', () => {
    landTemplates(
      [templateRow({ id: 't1' })],
      [
        templateDinner({
          id: 'i1',
          templateId: 't1',
          recipe: { __typename: 'Recipe', version: 1, id: 'r-1' },
        }),
      ],
    );
    const cache = seedCache([
      {
        fragment: PlannedRecipe_RecipeFragmentDoc,
        fragmentName: 'PlannedRecipe_recipe',
        data: {
          __typename: 'Recipe',
          version: 1,
          id: 'r-1',
          name: 'Ragu',
          imageUrl: null,
          servings: 4,
          totalTimeMinutes: 90,
        },
      },
    ]);
    const { result } = renderHookWithApollo(() => useMealTemplate('t1'), {
      cache,
    });

    expect(result.current.groupedByDay[0]?.items[0]?.recipeName).toBe('Ragu');
  });

  it('regroups a meal moved to another day', () => {
    landTemplate();
    const { result } = renderHookWithApollo(() => useMealTemplate('t1'));

    act(() => {
      landListRows([
        { table: 'meal_template_item', row: { id: 'i1', dayOffset: 1 } },
      ]);
    });

    expect(daysOf(result.current.groupedByDay)).toEqual([[1, ['i1', 'i2']]]);
  });
});

describe('useMealTemplateForEdit', () => {
  it('returns the template and its meals as a flat list', () => {
    landTemplate();
    const { result } = renderHookWithApollo(() => useMealTemplateForEdit('t1'));

    expect(result.current.template?.id).toBe('t1');
    expect(result.current.items.map(item => item.id)).toEqual(['i1', 'i2']);
    expect(result.current.state).toBe('ready');
  });

  it('holds no template and no meals while creating a new one', () => {
    const { result } = renderHookWithApollo(() =>
      useMealTemplateForEdit(undefined),
    );

    expect(result.current.template).toBeNull();
    expect(result.current.items).toEqual([]);
  });
});
