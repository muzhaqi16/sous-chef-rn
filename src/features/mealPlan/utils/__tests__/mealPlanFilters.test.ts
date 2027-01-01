import { MealPlanType } from '#graphql/generated/schemaTypes';
import { EMPTY_MEAL_PLAN_FILTERS, filterMealPlans } from '../mealPlanFilters';

const TODAY = '2026-03-10';

const plans = [
  {
    id: 'weekly',
    name: 'Weekly Groceries',
    description: null,
    planType: MealPlanType.Weekly,
    startsOn: '2026-03-08',
    endsOn: '2026-03-14', // active (contains TODAY)
  },
  {
    id: 'march',
    name: 'March Monthly',
    description: 'Batch cooking',
    planType: MealPlanType.Monthly,
    startsOn: '2026-03-01',
    endsOn: '2026-03-31', // active
  },
  {
    id: 'old',
    name: 'Old Weekly',
    description: null,
    planType: MealPlanType.Weekly,
    startsOn: '2026-02-01',
    endsOn: '2026-02-07', // past (not active)
  },
];

describe('filterMealPlans', () => {
  it('returns all plans with the empty filter', () => {
    expect(filterMealPlans(plans, EMPTY_MEAL_PLAN_FILTERS, TODAY)).toHaveLength(
      3,
    );
  });

  it('filters by case-insensitive name search', () => {
    const result = filterMealPlans(
      plans,
      { ...EMPTY_MEAL_PLAN_FILTERS, search: 'monthly' },
      TODAY,
    );
    expect(result.map(p => p.name)).toEqual(['March Monthly']);
  });

  it('matches the description too, as the server search does', () => {
    const result = filterMealPlans(
      plans,
      { ...EMPTY_MEAL_PLAN_FILTERS, search: ' batch ' },
      TODAY,
    );
    expect(result.map(p => p.name)).toEqual(['March Monthly']);
  });

  it('filters by plan type', () => {
    const result = filterMealPlans(
      plans,
      { ...EMPTY_MEAL_PLAN_FILTERS, planType: MealPlanType.Weekly },
      TODAY,
    );
    expect(result.map(p => p.name)).toEqual(['Weekly Groceries', 'Old Weekly']);
  });

  it('filters to only currently-active plans by date range', () => {
    const result = filterMealPlans(
      plans,
      { ...EMPTY_MEAL_PLAN_FILTERS, activeOnly: true },
      TODAY,
    );
    expect(result.map(p => p.name)).toEqual([
      'Weekly Groceries',
      'March Monthly',
    ]);
  });

  it('keeps a plan on its last day and drops it the day after', () => {
    const activeOnly = { ...EMPTY_MEAL_PLAN_FILTERS, activeOnly: true };

    expect(
      filterMealPlans(plans, activeOnly, '2026-03-14').map(p => p.id),
    ).toEqual(['weekly', 'march']);
    expect(
      filterMealPlans(plans, activeOnly, '2026-03-15').map(p => p.id),
    ).toEqual(['march']);
  });

  it('combines filters (active + weekly)', () => {
    const result = filterMealPlans(
      plans,
      { search: '', activeOnly: true, planType: MealPlanType.Weekly },
      TODAY,
    );
    expect(result.map(p => p.name)).toEqual(['Weekly Groceries']);
  });
});
