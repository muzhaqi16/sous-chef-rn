import type { ValidationError } from 'yup';
import type { TemplateMealChanges } from '#entities/mealPlan/domain/mealTemplate';
import {
  newMealTemplate,
  templateChanges,
  templateDefaults,
  templateFormValues,
  templateItemDefaults,
  templateItemSchema,
  templateMealChanges,
  templateSchema,
  type TemplateFormValues,
  type TemplateItemFormValues,
} from '../mealTemplateBuilderFormConfig';

/**
 * A field the person can fix is reported ON the field: an alert covers the form
 * and, once dismissed, does not say which field it meant. Two forms share this
 * screen, so each refusal has to name its own.
 */
describe('the meal-template builder schemas', () => {
  const template = { ...templateDefaults('WEEKLY'), name: 'Weeknights' };
  const item = { ...templateItemDefaults('BREAKFAST'), itemName: 'Porridge' };

  it('accepts a named template and a named item', async () => {
    await expect(templateSchema.validate(template)).resolves.toBeTruthy();
    await expect(templateItemSchema.validate(item)).resolves.toBeTruthy();
  });

  it('reports a blank template name on the template name field', async () => {
    const error = await templateSchema
      .validate({ ...template, name: '  ' })
      .catch((e: ValidationError) => e);

    expect((error as ValidationError).path).toBe('name');
  });

  it('reports a blank meal name on the ITEM name field', async () => {
    const error = await templateItemSchema
      .validate({ ...item, itemName: '' })
      .catch((e: ValidationError) => e);

    expect((error as ValidationError).path).toBe('itemName');
  });

  it('takes a day from the first to a year on, as it is shown', async () => {
    for (const itemDay of ['', '1', '366']) {
      await expect(
        templateItemSchema.validate({ ...item, itemDay }),
      ).resolves.toBeTruthy();
    }
    for (const itemDay of ['0', '1.5', '367']) {
      await expect(
        templateItemSchema.validate({ ...item, itemDay }),
      ).rejects.toThrow('Enter a day from 1 to 366.');
    }
  });

  it('refuses servings that are no whole number, on their field', async () => {
    await expect(
      templateSchema.validate({ ...template, defaultServings: '1.5' }),
    ).rejects.toMatchObject({ path: 'defaultServings' });
    await expect(
      templateItemSchema.validate({ ...item, itemServings: 'x' }),
    ).rejects.toMatchObject({ path: 'itemServings' });
  });

  it('needs no meal name when the item names a saved recipe', async () => {
    await expect(
      templateItemSchema.validate({
        ...item,
        itemName: '',
        itemRecipeId: 'recipe-1',
        itemRecipeName: 'Carbonara',
      }),
    ).resolves.toBeTruthy();
  });
});

describe('the template the form states', () => {
  const filled: TemplateFormValues = {
    name: ' Weeknights ',
    category: 'DINNER',
    defaultServings: '3',
    description: '  ',
    tags: ' quick , easy ,',
  };

  it('fills from the template as held', () => {
    expect(
      templateFormValues({
        id: 'tpl-1',
        name: 'Weeknights',
        description: null,
        templateCategory: 'DINNER',
        durationDays: 7,
        servings: 3,
        homeId: null,
        ownerId: 'user-1',
        tags: ['quick', 'easy'],
      }),
    ).toEqual({
      name: 'Weeknights',
      category: 'DINNER',
      defaultServings: '3',
      description: '',
      tags: 'quick, easy',
    });
  });

  it('is made trimmed, its tags tidied, with no blank description', () => {
    const meals = [
      { dayOffset: 0, mealType: 'DINNER' as const, meal: { recipeId: 'r-1' } },
    ];

    expect(newMealTemplate(filled, meals)).toEqual({
      name: 'Weeknights',
      templateCategory: 'DINNER',
      servings: 3,
      tags: ['quick', 'easy'],
      meals,
    });
  });

  it('saves only the fields changed, a blank description cleared and blank servings at two', () => {
    expect(
      templateChanges(
        { ...filled, defaultServings: '' },
        { name: true, description: true, defaultServings: true },
      ),
    ).toEqual({ name: 'Weeknights', description: null, servings: 2 });
    expect(templateChanges(filled, {})).toEqual({});
  });
});

describe('what an item edit changes', () => {
  const recipeItem = { recipeId: 'recipe-1', customMealName: '' };
  const customItem = { recipeId: null, customMealName: 'Leftovers' };
  const values = (
    item: Partial<TemplateItemFormValues>,
  ): TemplateItemFormValues => ({
    ...templateItemDefaults('DINNER'),
    itemDay: '3',
    itemServings: '6',
    ...item,
  });

  it('is each field changed, its day and servings read as numbers', () => {
    expect(
      templateMealChanges(
        values({ itemRecipeId: 'recipe-1', itemMealType: 'LUNCH' }),
        { itemDay: true, itemMealType: true, itemServings: true },
        recipeItem,
      ),
    ).toEqual({ dayOffset: 2, mealType: 'LUNCH', servings: 6 });
  });

  // `meal: { customMealName }` on a recipe row replaces the recipe server-side.
  it.each<
    [
      string,
      typeof recipeItem | typeof customItem,
      Partial<TemplateItemFormValues>,
      TemplateMealChanges,
    ]
  >([
    [
      'no meal when a recipe meal keeps its recipe',
      recipeItem,
      { itemRecipeId: 'recipe-1' },
      {},
    ],
    [
      'no meal when a custom meal keeps its name',
      customItem,
      { itemName: 'Leftovers ' },
      {},
    ],
    [
      'the other recipe when it is swapped',
      recipeItem,
      { itemRecipeId: 'recipe-2' },
      { meal: { recipeId: 'recipe-2' } },
    ],
    [
      'the trimmed name when a recipe meal is renamed',
      recipeItem,
      { itemName: ' Toast ' },
      { meal: { customMealName: 'Toast' } },
    ],
    [
      'the recipe when a custom meal takes one',
      customItem,
      { itemRecipeId: 'recipe-1' },
      { meal: { recipeId: 'recipe-1' } },
    ],
  ])('names %s', (_what, original, item, changes) => {
    expect(templateMealChanges(values(item), {}, original)).toEqual(changes);
  });
});
