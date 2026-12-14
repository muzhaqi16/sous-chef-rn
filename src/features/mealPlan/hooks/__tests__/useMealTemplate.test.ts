import { act } from '@testing-library/react-native';
import { aMealTemplate, aTemplateMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { useStore } from '#store';
import { useMealTemplate } from '../useMealTemplate';
import { useMealTemplateForEdit } from '../useMealTemplateForEdit';

const meal = (id: string, dayOffset: number) =>
  aTemplateMeal({ id, dayOffset, customMealName: `Meal ${id}` });

/** The template, with two meals on different days. */
const template = aMealTemplate({
  id: 't1',
  meals: [meal('i1', 0), meal('i2', 1)],
});

const daysOf = (groups: { dayOffset: number; items: { id: string }[] }[]) =>
  groups.map(g => [g.dayOffset, g.items.map(i => i.id)]);

afterEach(() => {
  useStore.setState({ apiReachable: true });
});

describe('useMealTemplate', () => {
  it('groups the meals by day', () => {
    const { result } = renderHookOnDevice(() => useMealTemplate('t1'), {
      seed: [template],
    });

    expect(daysOf(result.current.groupedByDay)).toEqual([
      [0, ['i1']],
      [1, ['i2']],
    ]);
    expect(result.current.hasResult).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it('is loading while the feed can still bring the template', () => {
    const { result } = renderHookOnDevice(() => useMealTemplate('t1'));

    expect(result.current.loading).toBe(true);
    expect(result.current.hasResult).toBe(false);
  });

  it('is not loading offline, where the template cannot come', () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderHookOnDevice(() => useMealTemplate('t1'));

    expect(result.current.loading).toBe(false);
  });

  it('names a meal from its recipe once its row is held', () => {
    const { result } = renderHookOnDevice(() => useMealTemplate('t1'), {
      seed: [
        aMealTemplate({
          id: 't1',
          meals: [aTemplateMeal({ id: 'i1', recipe: { id: 'r-1' } })],
        }),
        aRecipe({ id: 'r-1', name: 'Ragu' }),
      ],
    });

    expect(result.current.groupedByDay[0]?.items[0]?.recipeName).toBe('Ragu');
  });

  it('regroups a meal moved to another day', () => {
    const { result } = renderHookOnDevice(() => useMealTemplate('t1'), {
      seed: [template],
    });

    act(() => {
      seedDevice(
        aMealTemplate({ id: 't1', meals: [meal('i1', 1), meal('i2', 1)] }),
      );
    });

    expect(daysOf(result.current.groupedByDay)).toEqual([[1, ['i1', 'i2']]]);
  });
});

describe('useMealTemplateForEdit', () => {
  it('returns the template and its meals as a flat list', () => {
    const { result } = renderHookOnDevice(() => useMealTemplateForEdit('t1'), {
      seed: [template],
    });

    expect(result.current.template?.id).toBe('t1');
    expect(result.current.items.map(item => item.id)).toEqual(['i1', 'i2']);
    expect(result.current.state).toBe('ready');
  });

  it('holds no template and no meals while creating a new one', () => {
    const { result } = renderHookOnDevice(() =>
      useMealTemplateForEdit(undefined),
    );

    expect(result.current.template).toBeNull();
    expect(result.current.items).toEqual([]);
  });
});
