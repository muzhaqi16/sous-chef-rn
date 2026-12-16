import { act, renderHook } from '@testing-library/react-native';
import { aMealTemplate, aTemplateMeal } from '#/test-utils/builders/mealPlan';
import { seedDevice } from '#/test-utils/builders/seed';
import { useHeldMealTemplates, useTemplateMeals } from '../mealTemplateData';

const ONLINE = { active: true, offline: false };

describe('meal template data', () => {
  it('reads the templates the device holds, in the app’s terms', () => {
    seedDevice(
      aMealTemplate({
        id: 'tmpl-1',
        name: 'Soup week',
        description: 'Something warm',
        category: 'HOLIDAY',
        durationDays: 5,
        servings: 3,
        homeId: 'home-1',
        ownerId: 'user-2',
        tags: ['warm', 'quick'],
      }),
    );

    const { templates } = renderHook(() => useHeldMealTemplates(ONLINE)).result
      .current;

    // No `version`: the lock a write sends stays with the data layer.
    expect(templates).toEqual([
      {
        id: 'tmpl-1',
        name: 'Soup week',
        description: 'Something warm',
        templateCategory: 'HOLIDAY',
        durationDays: 5,
        servings: 3,
        homeId: 'home-1',
        ownerId: 'user-2',
        tags: ['warm', 'quick'],
      },
    ]);
  });

  it('orders the templates by name, whatever its case, then by id', () => {
    seedDevice(
      aMealTemplate({ id: 'b', name: 'weeknights' }),
      aMealTemplate({ id: 'c', name: 'Batch cooking' }),
      aMealTemplate({ id: 'a', name: 'Weeknights' }),
    );

    const { templates } = renderHook(() => useHeldMealTemplates(ONLINE)).result
      .current;

    expect(templates?.map(template => template.id)).toEqual(['c', 'a', 'b']);
  });

  it('follows a template’s edit, and keeps each other template’s value', () => {
    seedDevice(
      aMealTemplate({ id: 'a', name: 'A' }),
      aMealTemplate({ id: 'b', name: 'B' }),
    );
    const { result } = renderHook(() => useHeldMealTemplates(ONLINE));
    const [first] = result.current.templates ?? [];

    act(() => {
      seedDevice(aMealTemplate({ id: 'b', name: 'C' }));
    });

    const [kept, changed] = result.current.templates ?? [];
    expect(kept).toBe(first);
    expect(changed?.name).toBe('C');
  });

  it('reads a template’s meals in the app’s terms, by day', () => {
    const later = aTemplateMeal({
      id: 'mti-2',
      dayOffset: 2,
      mealType: 'LUNCH',
    });
    const cooked = aTemplateMeal({
      id: 'mti-1',
      recipe: { id: 'recipe-1' },
      customMealName: null,
      servings: 2,
    });
    seedDevice(
      aMealTemplate({ id: 'tmpl-1', meals: [later, cooked] }),
      aMealTemplate({ id: 'tmpl-2', meals: [aTemplateMeal({ id: 'mti-3' })] }),
    );

    const meals = renderHook(() => useTemplateMeals('tmpl-1')).result.current;

    expect(meals).toEqual([cooked, later]);
  });
});
