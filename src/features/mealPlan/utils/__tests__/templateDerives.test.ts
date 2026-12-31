import { aPlannedMeal, aTemplateMeal } from '#/test-utils/builders/mealPlan';
import type { MealPlanType } from '#entities/mealPlan/domain/mealPlan';
import {
  planFromTemplate,
  type TemplateToPlan,
} from '#features/mealPlan/utils/planFromTemplate';
import {
  templateFromPlan,
  type PlanToTemplate,
} from '#features/mealPlan/utils/templateFromPlan';
import {
  duplicateTemplate,
  type SourceTemplate,
} from '#features/mealPlan/utils/duplicateTemplate';

/**
 * A plan's meals carry absolute days (`LocalDate` keys) and a template's carry
 * a day offset from its start. Converting between the two is the whole job, so
 * each case pins one end of that round trip.
 */

let next = 0;
const mintId = () => `minted-${++next}`;
beforeEach(() => {
  next = 0;
});

/** A recipe dinner on the first day, leftovers for lunch on the third. */
const templateMeals = [
  aTemplateMeal({
    id: 'ti-1',
    servings: 2,
    notes: 'crispy',
    customMealName: null,
    recipe: { id: 'recipe-1' },
  }),
  aTemplateMeal({ id: 'ti-2', dayOffset: 2, mealType: 'LUNCH' }),
];

const [firstMeal, lastMeal] = templateMeals;

describe('laying a template onto dates', () => {
  const source: TemplateToPlan = {
    template: {
      id: 'template-1',
      name: 'Weeknights',
      description: 'Quick dinners',
      durationDays: 3,
      servings: 2,
      homeId: 'home-1',
    },
    meals: templateMeals,
  };

  /** `source` stating `durationDays` days. */
  const lasting = (durationDays: number, meals = source.meals) => ({
    template: { ...source.template, durationDays },
    meals,
  });

  it('dates every meal from the chosen start plus its offset', () => {
    const { meals } = planFromTemplate(source, {
      startsOn: '2026-02-02',
      planType: 'WEEKLY',
      mintId,
    });

    expect(meals.map(i => i.plannedOn)).toEqual(['2026-02-02', '2026-02-04']);
  });

  it('ends the plan on its last covered day, counted inclusively', () => {
    const { plan } = planFromTemplate(source, {
      startsOn: '2026-02-02',
      planType: 'WEEKLY',
      mintId,
    });

    // Three days starting Monday ends Wednesday, not Thursday.
    expect(plan.endsOn).toBe('2026-02-04');
  });

  it('starts and ends a one-day template on the same date', () => {
    const { plan } = planFromTemplate(lasting(1, [firstMeal!]), {
      startsOn: '2026-02-02',
      planType: 'WEEKLY',
      mintId,
    });

    expect(plan.startsOn).toBe('2026-02-02');
    expect(plan.endsOn).toBe('2026-02-02');
  });

  it('treats a template stating no days as one day', () => {
    const { plan } = planFromTemplate(lasting(0, []), {
      startsOn: '2026-02-02',
      planType: 'WEEKLY',
      mintId,
    });

    expect(plan.endsOn).toBe('2026-02-02');
  });

  it('covers a meal that falls past the declared length', () => {
    const { plan } = planFromTemplate(lasting(1), {
      startsOn: '2026-02-02',
      planType: 'WEEKLY',
      mintId,
    });

    expect(plan.endsOn).toBe('2026-02-04');
  });

  it('lays the days out across a month boundary', () => {
    const { plan, meals } = planFromTemplate(lasting(7), {
      startsOn: '2026-01-29',
      planType: 'WEEKLY',
      mintId,
    });

    expect(plan.endsOn).toBe('2026-02-04');
    expect(meals.map(i => i.plannedOn)).toEqual(['2026-01-29', '2026-01-31']);
  });

  // 8 March 2026 loses an hour in the US; 29 March does in Europe.
  it.each([
    ['2026-03-07', ['2026-03-07', '2026-03-08', '2026-03-09']],
    ['2026-03-28', ['2026-03-28', '2026-03-29', '2026-03-30']],
  ])(
    'lays one day per offset from %s, over a 23-hour day',
    (startsOn, days) => {
      const { plan, meals } = planFromTemplate(
        {
          ...source,
          meals: [0, 1, 2].map(dayOffset => ({
            ...firstMeal!,
            id: `ti-day-${dayOffset}`,
            dayOffset,
          })),
        },
        { startsOn: startsOn, planType: 'WEEKLY', mintId },
      );

      expect(meals.map(i => i.plannedOn)).toEqual(days);
      expect(plan.endsOn).toBe(days[2]);
    },
  );

  it('states the plan: its source, the template fields, the caller options, the dates', () => {
    const { plan, source: from } = planFromTemplate(source, {
      startsOn: '2026-02-02',
      planType: 'MONTHLY',
      budget: { amount: 80, currencyCode: 'EUR' },
      dietaryProfileId: 'profile-1',
      servings: 6,
      mintId,
    });

    expect(from).toEqual({ templateId: 'template-1' });
    expect(plan).toEqual({
      id: 'minted-1',
      name: 'Weeknights',
      startsOn: '2026-02-02',
      endsOn: '2026-02-04',
      planType: 'MONTHLY',
      description: 'Quick dinners',
      budget: { amount: 80, currencyCode: 'EUR' },
      dietaryProfileId: 'profile-1',
      servings: 6,
      homeId: 'home-1',
    });
  });

  it('takes the template name unless one is given', () => {
    const opts: {
      startsOn: string;
      planType: MealPlanType;
      mintId: () => string;
    } = {
      startsOn: '2026-02-02',
      planType: 'WEEKLY',
      mintId,
    };

    expect(planFromTemplate(source, opts).plan.name).toBe('Weeknights');
    expect(
      planFromTemplate(source, { ...opts, name: 'My week' }).plan.name,
    ).toBe('My week');
  });

  it('takes the template name when the given one is blank, and trims a real one', () => {
    const opts: {
      startsOn: string;
      planType: MealPlanType;
      mintId: () => string;
    } = {
      startsOn: '2026-02-02',
      planType: 'WEEKLY',
      mintId,
    };

    expect(planFromTemplate(source, { ...opts, name: '' }).plan.name).toBe(
      'Weeknights',
    );
    expect(planFromTemplate(source, { ...opts, name: '   ' }).plan.name).toBe(
      'Weeknights',
    );
    expect(
      planFromTemplate(source, { ...opts, name: '  My week ' }).plan.name,
    ).toBe('My week');
  });

  it('parents every meal to the minted plan', () => {
    const { plan, meals } = planFromTemplate(source, {
      startsOn: '2026-02-02',
      planType: 'WEEKLY',
      mintId,
    });

    expect(meals.every(i => i.mealPlanId === plan.id)).toBe(true);
  });

  it.each([
    ['the template default', {}, [2, 4]],
    ['the servings asked for', { servings: 6 }, [2, 6]],
  ])('plans a meal stating no servings for %s', (_whose, stated, servings) => {
    const { meals } = planFromTemplate(
      { ...source, template: { ...source.template, servings: 4 } },
      { startsOn: '2026-02-02', planType: 'WEEKLY', mintId, ...stated },
    );

    expect(meals.map(i => i.servings)).toEqual(servings);
  });

  it('leaves out a meal naming neither a recipe nor itself', () => {
    const unnamed = { ...firstMeal!, recipe: null, customMealName: null };

    const { meals, leftOut } = planFromTemplate(
      { ...source, meals: [unnamed] },
      { startsOn: '2026-02-02', planType: 'WEEKLY', mintId },
    );

    expect(meals).toHaveLength(0);
    expect(leftOut).toEqual([{ meal: unnamed, reason: 'unnamed' }]);
  });
});

describe('cutting a template from a plan', () => {
  const dinner = aPlannedMeal({
    id: 'mpi-1',
    recipe: { id: 'recipe-1' },
    customMealName: null,
    servings: 2,
  });
  const lunch = aPlannedMeal({
    id: 'mpi-2',
    plannedOn: '2026-01-08',
    mealType: 'LUNCH',
  });
  /** A week from the 5th: a recipe dinner on its first day, leftovers on its fourth. */
  const source: PlanToTemplate = {
    plan: {
      servings: 4,
      homeId: 'home-1',
      startsOn: '2026-01-05',
      endsOn: '2026-01-11',
    },
    meals: [dinner, lunch],
  };

  it('turns each meal date into an offset from the plan start', () => {
    const { template } = templateFromPlan(source, { name: 'Cut', mintId });

    expect(template.meals.map(i => i.dayOffset)).toEqual([0, 3]);
  });

  it('keeps the first meal of each day and meal type, as a template holds one', () => {
    const second = { ...dinner, id: 'second-dinner' };

    const { template, leftOut } = templateFromPlan(
      {
        ...source,
        meals: [
          dinner,
          second,
          { ...dinner, id: 'next-day', plannedOn: '2026-01-06' },
        ],
      },
      { name: 'Cut', mintId },
    );

    expect(template.meals.map(i => i.dayOffset)).toEqual([0, 1]);
    expect(leftOut).toEqual([{ meal: second, reason: 'slotTaken' }]);
  });

  it('counts the span inclusively', () => {
    const { template } = templateFromPlan(source, { name: 'Cut', mintId });

    // The 5th to the 11th is seven days, not the six the endpoints differ by.
    expect(template.durationDays).toBe(7);
  });

  it('is one day long for a plan that starts and ends on the same day', () => {
    const { template } = templateFromPlan(
      {
        plan: {
          ...source.plan,
          startsOn: '2026-01-05',
          endsOn: '2026-01-05',
        },
        meals: [dinner],
      },
      { name: 'Cut', mintId },
    );

    expect(template.durationDays).toBe(1);
    expect(template.meals.map(i => i.dayOffset)).toEqual([0]);
  });

  it('counts offsets and the span across a month boundary', () => {
    const { template } = templateFromPlan(
      {
        plan: {
          ...source.plan,
          startsOn: '2026-01-29',
          endsOn: '2026-02-04',
        },
        meals: [
          { ...dinner, plannedOn: '2026-01-31' },
          { ...lunch, plannedOn: '2026-02-04' },
        ],
      },
      { name: 'Cut', mintId },
    );

    expect(template.meals.map(i => i.dayOffset)).toEqual([2, 6]);
    expect(template.durationDays).toBe(7);
  });

  // 8 March 2026 loses an hour in the US; 29 March does in Europe.
  it.each([
    ['2026-03-07', '2026-03-09', '2026-03-13'],
    ['2026-03-28', '2026-03-30', '2026-04-03'],
  ])(
    'counts a 23-hour day as one day of the span and of an offset, from %s',
    (startsOn, mealDate, endsOn) => {
      const { template } = templateFromPlan(
        {
          plan: { ...source.plan, startsOn: startsOn, endsOn: endsOn },
          meals: [{ ...dinner, plannedOn: mealDate }],
        },
        { name: 'Cut', mintId },
      );

      expect(template.meals.map(i => i.dayOffset)).toEqual([2]);
      expect(template.durationDays).toBe(7);
    },
  );

  it('lays back onto the days it was cut from', () => {
    const { template } = templateFromPlan(source, { name: 'Cut', mintId });

    const relaid = planFromTemplate(
      {
        template: {
          id: template.id,
          name: template.name,
          description: null,
          durationDays: template.durationDays ?? 0,
          servings: template.servings ?? 0,
          homeId: null,
        },
        meals: template.meals.map(meal =>
          aTemplateMeal({
            id: meal.id!,
            dayOffset: meal.dayOffset,
            mealType: meal.mealType,
            ...('recipeId' in meal.meal
              ? { recipe: { id: meal.meal.recipeId }, customMealName: null }
              : { customMealName: meal.meal.customMealName }),
          }),
        ),
      },
      { startsOn: source.plan.startsOn, planType: 'WEEKLY', mintId },
    );

    expect(relaid.plan.endsOn).toBe(source.plan.endsOn);
    expect(relaid.meals.map(i => i.plannedOn)).toEqual(
      source.meals.map(meal => meal.plannedOn),
    );
  });

  it('carries the plan servings over as the template default', () => {
    expect(
      templateFromPlan(source, { name: 'Cut', mintId }).template.servings,
    ).toBe(4);
  });

  it('takes the category and tags from the caller, not the plan', () => {
    const { template } = templateFromPlan(source, {
      name: 'Cut',
      category: 'CUSTOM',
      tags: ['fast'],
      mintId,
    });

    expect(template.templateCategory).toBe('CUSTOM');
    expect(template.tags).toEqual(['fast']);
  });
});

describe('duplicating a template', () => {
  const source: SourceTemplate = {
    template: {
      description: 'Quick dinners',
      templateCategory: 'CUSTOM',
      durationDays: 3,
      servings: 2,
      tags: ['quick'],
      homeId: 'home-1',
    },
    meals: templateMeals,
  };

  it('copies every meal at its own offset under a new name', () => {
    const { template } = duplicateTemplate(source, {
      newName: 'Weeknights (Copy)',
      mintId,
    });

    expect(template.name).toBe('Weeknights (Copy)');
    expect(template.meals.map(i => i.dayOffset)).toEqual([0, 2]);
    expect(template.durationDays).toBe(3);
  });

  it('mints a fresh id for the copy and each of its meals', () => {
    const { template } = duplicateTemplate(source, {
      newName: 'Copy',
      mintId,
    });

    // Meals are minted first, the template last.
    expect(template.meals.map(i => i.id)).toEqual(['minted-1', 'minted-2']);
    expect(template.id).toBe('minted-3');
  });

  it('leaves out a meal naming neither a recipe nor itself', () => {
    const unnamed = { ...lastMeal!, customMealName: null };

    const { template, leftOut } = duplicateTemplate(
      { ...source, meals: [unnamed] },
      { newName: 'Copy', mintId },
    );

    expect(template.meals).toHaveLength(0);
    expect(leftOut).toEqual([{ meal: unnamed, reason: 'unnamed' }]);
  });
});
