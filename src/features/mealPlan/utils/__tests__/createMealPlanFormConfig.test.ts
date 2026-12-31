import { ValidationError } from 'yup';
import type { NewMealPlan } from '#entities/mealPlan/domain/mealPlan';
import {
  createMealPlanDefaults,
  createMealPlanSchema,
  newMealPlan,
  PERSONAL_VALUE,
  type CreateMealPlanFormValues,
} from '../createMealPlanFormConfig';

/**
 * A field the person can fix is reported ON the field: an alert covers the form
 * and, once dismissed, does not say which field it meant. These cases pin what
 * the schema refuses and where it attaches the message.
 */
describe('the create-meal-plan schema', () => {
  const valid = createMealPlanDefaults(null);

  it('accepts the defaults once a name is typed', async () => {
    await expect(
      createMealPlanSchema.validate({ ...valid, name: 'Week one' }),
    ).resolves.toBeTruthy();
  });

  it('refuses a blank name, on the name field', async () => {
    await expect(
      createMealPlanSchema.validate({ ...valid, name: '   ' }),
    ).rejects.toThrow(ValidationError);

    const error = await createMealPlanSchema
      .validate({ ...valid, name: '' })
      .catch((e: ValidationError) => e);

    expect((error as ValidationError).path).toBe('name');
  });

  it.each([
    ['startsOn', { startsOn: null }],
    ['name', { name: 'n'.repeat(256) }],
    ['description', { description: 'd'.repeat(2001) }],
    ['budget', { budget: 'sixty' }],
    ['servings', { servings: '1.5' }],
  ])('refuses a %s the API would, on its field', async (field, typed) => {
    const error = await createMealPlanSchema
      .validate({ ...valid, name: 'Week one', ...typed })
      .catch((e: ValidationError) => e);

    expect((error as ValidationError).path).toBe(field);
  });

  it('defaults to the selected home, and to personal without one', () => {
    expect(createMealPlanDefaults('home-1').homeSelection).toBe('home-1');
    expect(createMealPlanDefaults(null).homeSelection).toBe(PERSONAL_VALUE);
    expect(createMealPlanDefaults(null).planType).toBe('WEEKLY');
  });
});

describe('the plan the form states', () => {
  const filled: CreateMealPlanFormValues = {
    ...createMealPlanDefaults(null),
    name: ' Week one ',
    startsOn: new Date(2026, 2, 2),
  };
  const beside = { currencyCode: 'EUR', dietaryProfileId: 'profile-1' };

  it('is none before a start day is picked', () => {
    expect(newMealPlan({ ...filled, startsOn: null }, beside)).toBeNull();
  });

  it("is a week of the person's own, with a blank description and servings left to defaults", () => {
    expect(
      newMealPlan({ ...filled, description: '  ', servings: '' }, beside),
    ).toEqual({
      name: 'Week one',
      planType: 'WEEKLY',
      startsOn: '2026-03-02',
      endsOn: '2026-03-08',
      servings: 2,
    });
  });

  it.each<
    [
      string,
      Partial<CreateMealPlanFormValues>,
      string | null,
      Partial<NewMealPlan>,
    ]
  >([
    [
      "a budget, in the account's currency",
      { budget: '12,50' },
      'profile-1',
      { budget: { amount: 12.5, currencyCode: 'EUR' } },
    ],
    [
      'no nutrition tracked unasked',
      {},
      'profile-1',
      { dietaryProfileId: undefined },
    ],
    [
      'no nutrition tracked without a profile',
      { trackNutrition: true },
      null,
      { dietaryProfileId: undefined },
    ],
    [
      'the home it is shared with',
      { homeSelection: 'home-1' },
      null,
      { homeId: 'home-1' },
    ],
  ])('states %s', (_what, values, dietaryProfileId, stated) => {
    expect(
      newMealPlan({ ...filled, ...values }, { ...beside, dietaryProfileId }),
    ).toMatchObject(stated);
  });
});
