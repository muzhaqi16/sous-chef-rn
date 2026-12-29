'use no memo';

import { renderHook, act } from '@testing-library/react-native';
import {
  Cuisine,
  Difficulty,
  RecipeCategory,
  RecipeStatus,
  Diet,
  HealthGoal,
  Intolerance,
} from '#graphql/generated/schemaTypes';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import { aRecipeAnswer, type RecipeSeed } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { theUnits } from '#/test-utils/builders/reference';
import { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { useRecipeFormWrites } from '#features/recipes/hooks/useRecipeFormWrites';
import { useRecipeForm } from '../useRecipeForm';

beforeEach(() => {
  jest.clearAllMocks();
});

const RECIPE_ID = 'recipe-1';

type RecipeAnswer = AnswerOf<typeof GetRecipeDocument>;

/**
 * The server's answer for the recipe an edit opens: a draft with no optional
 * field set and its whole ingredient list unless stated, `fields` over it.
 */
const answerOf = (
  seed: Omit<RecipeSeed, 'id'>,
  fields: NonNullable<RecipeAnswer['recipe']> = {},
  { more = false }: { more?: boolean } = {},
): RecipeAnswer => ({
  recipe: {
    ...aRecipeAnswer({ id: RECIPE_ID, ...seed }, { more }).recipe,
    ...fields,
  },
});

/** The form, filled as the screen fills it from what the device read. */
async function filledFrom(answer: RecipeAnswer) {
  const server = new EdgeServer().answers(GetRecipeDocument, answer);
  const { result } = renderHookOnDevice(
    () => ({
      ...useRecipeForm(),
      editable: useRecipeFormWrites(RECIPE_ID).editable,
    }),
    { link: server.link, seed: [theUnits('cup', 'tbsp')] },
  );
  await server.answered(GetRecipeDocument);
  const { editable } = result.current;
  if (!editable) throw new Error('the recipe was not read');
  act(() => {
    result.current.populateFromRecipe(editable);
  });
  return result;
}

describe('useRecipeForm', () => {
  it('initializes with default state', () => {
    const { result } = renderHook(() => useRecipeForm());

    expect(result.current.state.name).toBe('');
    expect(result.current.state.servings).toBe('4');
    expect(result.current.state.ingredients).toEqual([]);
    expect(result.current.state.steps).toEqual([]);
    expect(result.current.state.diets).toEqual([]);
  });

  it('updateField updates a single field', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'Pasta Carbonara');
    });

    expect(result.current.state.name).toBe('Pasta Carbonara');
  });

  it('addIngredient adds a new ingredient', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.addIngredient({ name: 'Eggs', quantity: 3 });
    });

    expect(result.current.state.ingredients).toHaveLength(1);
    expect(result.current.state.ingredients[0]!.name).toBe('Eggs');
    expect(result.current.state.ingredients[0]!.quantity).toBe(3);
    expect(result.current.state.ingredients[0]!.sortOrder).toBe(0);
  });

  it('updateIngredient updates existing ingredient', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.addIngredient({ name: 'Eggs' });
    });

    const ingredientId = result.current.state.ingredients[0]!.id;

    act(() => {
      result.current.updateIngredient(ingredientId, { name: 'Large Eggs' });
    });

    expect(result.current.state.ingredients[0]!.name).toBe('Large Eggs');
  });

  it('removeIngredient removes an ingredient', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.addIngredient({ name: 'Eggs' });
      result.current.addIngredient({ name: 'Bacon' });
    });

    const firstIngredientId = result.current.state.ingredients[0]!.id;

    act(() => {
      result.current.removeIngredient(firstIngredientId);
    });

    expect(result.current.state.ingredients).toHaveLength(1);
    expect(result.current.state.ingredients[0]!.name).toBe('Bacon');
  });

  it('addStep adds a new step', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.addStep({ instruction: 'Boil water', section: '' });
    });

    expect(result.current.state.steps).toHaveLength(1);
    expect(result.current.state.steps[0]!.instruction).toBe('Boil water');
  });

  it('updateStep modifies the instruction and its heading', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.addStep({ instruction: 'Boil water', section: '' });
    });

    const stepId = result.current.state.steps[0]!.id;

    act(() => {
      result.current.updateStep(stepId, {
        instruction: 'Boil salted water',
        section: 'Pasta',
      });
    });

    expect(result.current.state.steps[0]).toMatchObject({
      instruction: 'Boil salted water',
      section: 'Pasta',
    });
  });

  it('removeStep removes a step', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.addStep({ instruction: 'Step 1', section: '' });
      result.current.addStep({ instruction: 'Step 2', section: '' });
    });

    const firstStepId = result.current.state.steps[0]!.id;

    act(() => {
      result.current.removeStep(firstStepId);
    });

    expect(result.current.state.steps).toHaveLength(1);
  });

  // Each refusal has to reach the FIELD it is about — the screen renders the
  // name's under its input and the two lists' under their sections — so the
  // submit is driven through `handleSubmit` and the errors read back per key.
  const submit = async (result: {
    current: ReturnType<typeof useRecipeForm>;
  }) => {
    await act(async () => {
      await result.current.handleSubmit(async () => {})();
    });
  };

  it('attaches the missing-name refusal to `name`', async () => {
    const { result } = renderHook(() => useRecipeForm());

    await submit(result);
    expect(result.current.errors.name?.message).toBe('Recipe name is required');
  });

  it('attaches the empty-list refusal to `ingredients`', async () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'Test Recipe');
    });

    await submit(result);
    expect(result.current.errors.ingredients?.message).toBe(
      'At least one ingredient is required',
    );
    expect(result.current.errors.name).toBeUndefined();
  });

  // A recipe holds at most 100 ingredients.
  describe('the ingredient limit', () => {
    /** The check a list change starts resolves without a timer. */
    const validated = () => act(async () => undefined);

    const fill = (
      result: { current: ReturnType<typeof useRecipeForm> },
      count: number,
    ) => {
      act(() => {
        result.current.updateField('name', 'Test Recipe');
        result.current.addStep({ instruction: 'Cook', section: '' });
        for (let index = 0; index < count; index += 1) {
          result.current.addIngredient({ name: `Ingredient ${index}` });
        }
      });
    };

    it('attaches the refusal of a 101st ingredient to `ingredients`', async () => {
      const { result } = renderHook(() => useRecipeForm());
      fill(result, MAX_RECIPE_INGREDIENTS + 1);

      await submit(result);

      expect(result.current.state.ingredients).toHaveLength(101);
      expect(result.current.errors.ingredients?.message).toBe(
        'A recipe can have at most 100 ingredients',
      );
    });

    it('raises nothing for exactly 100', async () => {
      const { result } = renderHook(() => useRecipeForm());
      fill(result, MAX_RECIPE_INGREDIENTS);

      await submit(result);

      expect(result.current.state.ingredients).toHaveLength(100);
      expect(result.current.errors).toEqual({});
    });

    // An ingredient change validates the list, so the message does not wait
    // for a save, and goes once the list is back within the limit.
    it('reports the 101st ingredient as it is added, and clears on a removal', async () => {
      const { result } = renderHook(() => useRecipeForm());
      fill(result, MAX_RECIPE_INGREDIENTS);
      await validated();
      expect(result.current.errors.ingredients).toBeUndefined();

      act(() => {
        result.current.addIngredient({ name: 'One too many' });
      });
      await validated();
      expect(result.current.errors.ingredients?.message).toBe(
        'A recipe can have at most 100 ingredients',
      );

      const [first] = result.current.state.ingredients;
      act(() => {
        result.current.removeIngredient(first!.id);
      });
      await validated();
      expect(result.current.errors.ingredients).toBeUndefined();
    });
  });

  it('attaches the empty-list refusal to `steps`', async () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'Test Recipe');
      result.current.addIngredient({ name: 'Egg' });
    });

    await submit(result);
    expect(result.current.errors.steps?.message).toBe(
      'At least one instruction step is required',
    );
  });

  it('attaches a blank ingredient name to that ingredient, not the list', async () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'Test Recipe');
      result.current.addIngredient();
      result.current.addStep({ instruction: 'Step 1', section: '' });
    });

    await submit(result);
    expect(result.current.errors.ingredients?.[0]?.name?.message).toBe(
      'All ingredients must have a name',
    );
  });

  it('raises nothing for a valid form', async () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'Test Recipe');
      result.current.addIngredient({ name: 'Egg' });
      result.current.addStep({ instruction: 'Cook egg', section: '' });
    });

    await submit(result);
    expect(result.current.errors).toEqual({});
  });

  it('buildNewRecipe reads the form as a new recipe', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'Test Recipe');
      result.current.updateField('servings', '6');
      result.current.addIngredient({ name: 'Flour', quantity: 2 });
      result.current.addStep({ instruction: 'Mix ingredients', section: '' });
    });

    const recipe = result.current.buildNewRecipe();

    expect(recipe.name).toBe('Test Recipe');
    expect(recipe.servings).toBe(6);
    expect(recipe.lines).toEqual([
      expect.objectContaining({ name: 'Flour', quantity: 2 }),
    ]);
    expect(recipe.steps).toEqual([{ text: 'Mix ingredients', section: null }]);
  });

  it('the builders read what was typed since the last render', () => {
    const { result } = renderHook(() => useRecipeForm());
    const { buildNewRecipe, buildRecipeEdit } = result.current;

    act(() => {
      result.current.updateField('name', 'Test Recipe');
    });

    expect(buildNewRecipe().name).toBe('Test Recipe');
    expect(buildRecipeEdit().content.name).toBe('Test Recipe');
  });

  it('buildNewRecipe serves four when the servings are left blank', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'Test Recipe');
      result.current.updateField('servings', '');
    });

    expect(result.current.buildNewRecipe().servings).toBe(4);
  });

  it('buildRecipeEdit reads the form as the edit of a recipe', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'Updated Recipe');
      result.current.addStep({ instruction: 'New step', section: '' });
    });

    const { content } = result.current.buildRecipeEdit();

    expect(content.name).toBe('Updated Recipe');
    expect(content.steps).toEqual([{ text: 'New step', section: null }]);
  });

  it('buildRecipeEdit carries tips, tags, and attribution', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'R');
      result.current.updateField('tips', 'Chill the dough.');
      result.current.updateField('tags', 'quick, vegan , ');
      result.current.updateField('originalAuthor', 'Grandma');
    });

    const { content } = result.current.buildRecipeEdit();
    expect(content.tips).toBe('Chill the dough.');
    // Comma field is split, trimmed, and empties dropped.
    expect(content.tags).toEqual(['quick', 'vegan']);
    expect(content.originalAuthor).toBe('Grandma');
  });

  it('buildRecipeEdit carries nutrition and dietary edits', () => {
    // Pins: an edit carries nutrition and dietary tags, as a new recipe does.
    // Omitting them silently discards calories and diet edits made in edit
    // mode on save.
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', 'R');
      result.current.updateField('caloriesPerServing', '320');
      result.current.updateField('diets', [Diet.Keto]);
      result.current.updateField('healthGoals', [HealthGoal.HighProtein]);
      result.current.updateField('intolerances', [Intolerance.Dairy]);
    });

    const { content } = result.current.buildRecipeEdit();
    expect(content.caloriesPerServing).toBe(320);
    expect(content.diets).toEqual([Diet.Keto]);
    expect(content.healthGoals).toEqual([HealthGoal.HighProtein]);
    expect(content.intolerances).toEqual([Intolerance.Dairy]);
  });

  it('buildRecipeEdit reads an emptied field as blank, which a save clears', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('name', '');
      result.current.updateField('servings', '');
      result.current.updateField('description', '  ');
      result.current.updateField('notes', '');
      result.current.updateField('tips', '');
      result.current.updateField('originalAuthor', '');
      result.current.updateField('cuisines', []);
      result.current.updateField('prepTimeMinutes', '');
      result.current.updateField('cookTimeMinutes', '');
      result.current.updateField('caloriesPerServing', '');
      result.current.updateField('diets', []);
      result.current.updateField('healthGoals', []);
      result.current.updateField('intolerances', []);
    });

    expect(result.current.buildRecipeEdit().content).toEqual(
      expect.objectContaining({
        name: '',
        servings: null,
        description: null,
        notes: null,
        tips: null,
        originalAuthor: null,
        videoUrl: null,
        cuisines: [],
        prepTimeMinutes: null,
        cookTimeMinutes: null,
        caloriesPerServing: null,
        diets: [],
        healthGoals: [],
        intolerances: [],
      }),
    );
  });

  it('buildRecipeEdit reads an emptied tag field as no tags', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.updateField('tags', ' , ');
    });

    expect(result.current.buildRecipeEdit().content.tags).toEqual([]);
  });

  describe('filled from the recipe an edit opens', () => {
    it('populateFromRecipe fills form from recipe data', async () => {
      const result = await filledFrom(
        answerOf(
          {
            name: 'Existing Recipe',
            servings: 2,
            diets: [Diet.Keto],
            lines: [{ id: 'ing-1', name: 'Salt', quantity: 1 }],
          },
          {
            version: 4,
            healthGoals: [HealthGoal.HighProtein],
            intolerances: [Intolerance.Dairy],
            instructions: [{ number: 1, text: 'Add salt', section: 'Sauce' }],
          },
        ),
      );

      expect(result.current.state.name).toBe('Existing Recipe');
      expect(result.current.state.servings).toBe('2');
      expect(result.current.state.ingredients).toHaveLength(1);
      expect(result.current.state.steps).toHaveLength(1);
      // A save replaces the whole method, so the headings go back with it.
      expect(result.current.buildRecipeEdit().content.steps).toEqual([
        { text: 'Add salt', section: 'Sauce' },
      ]);
      // Pins: editing a recipe preserves its dietary classification. Hardcoding
      // [] on populate wipes the tags on the next save.
      expect(result.current.state.diets).toEqual([Diet.Keto]);
      expect(result.current.state.healthGoals).toEqual([
        HealthGoal.HighProtein,
      ]);
      expect(result.current.state.intolerances).toEqual([Intolerance.Dairy]);
      // A save is judged from the recipe it loaded, so an edit made since is
      // refused.
      expect(result.current.buildRecipeEdit()).toEqual(
        expect.objectContaining({
          seen: result.current.editable?.seen,
          linesUnread: false,
        }),
      );
    });

    // The API matches a replaced ingredient by name, so a renamed one keeps its
    // line as written only when the form sends it back.
    it("keeps an ingredient's line as written and its unit through a rename", async () => {
      const { recipe } = answerOf({
        lines: [
          {
            id: 'ing-1',
            name: 'all-purpose flour',
            quantity: 2.5,
            unit: 'cup',
          },
        ],
      });
      const connection = recipe?.ingredientsConnection;
      const result = await filledFrom({
        recipe: {
          ...recipe,
          ingredientsConnection: {
            ...connection,
            edges: connection?.edges?.map(edge => ({
              ...edge,
              node: {
                ...edge?.node,
                originalText: '2 ½ cups all-purpose flour, sifted',
              },
            })),
          },
        },
      });
      const [loaded] = result.current.state.ingredients;
      expect(loaded?.unitLabel).toBe('cup');
      act(() => {
        result.current.updateIngredient(loaded!.id, { name: 'bread flour' });
      });

      expect(result.current.buildRecipeEdit().content.lines[0]).toMatchObject({
        name: 'bread flour',
        originalText: '2 ½ cups all-purpose flour, sifted',
      });
    });

    // A save sends the whole form: filled from the live recipe, it would set
    // every change the pending edit holds back to the published value.
    it('populateFromRecipe reopens a pending edit from what it proposes', async () => {
      const result = await filledFrom(
        answerOf(
          { name: 'Live Name', servings: 2, status: 'PUBLISHED' },
          {
            tags: ['live'],
            instructions: [{ number: 1, text: 'Live step' }],
            pendingRevision: {
              __typename: 'RecipeRevision',
              version: 1,
              id: 'rev-1',
              proposed: {
                __typename: 'RecipeContent',
                name: 'Proposed Name',
                description: 'Proposed description',
                imageUrl: null,
                videoUrl: null,
                servings: 6,
                prepTimeMinutes: 15,
                cookTimeMinutes: 30,
                caloriesPerServing: null,
                difficulty: Difficulty.Medium,
                statedCategory: RecipeCategory.MainCourse,
                cuisines: [Cuisine.Italian],
                diets: [],
                healthGoals: [],
                intolerances: [],
                notes: null,
                tips: null,
                originalAuthor: null,
                tags: ['proposed'],
                instructions: [{ number: 1, text: 'Proposed step' }],
                ingredients: [
                  {
                    __typename: 'RecipeIngredientLine',
                    name: 'Olive oil',
                    quantity: {
                      __typename: 'Quantity',
                      value: 2,
                      unit: { __typename: 'Unit', id: 'unit-tbsp' },
                    },
                    item: {
                      __typename: 'Item',
                      version: 1,
                      id: 'item-oil',
                      name: 'Olive oil',
                      imageUrl: null,
                    },
                    isOptional: false,
                    notes: null,
                    preparation: null,
                    sortOrder: 0,
                    section: null,
                  },
                ],
              },
            },
          },
          // The live recipe is over the ingredient limit, so the device holds
          // part of its list; the proposed one is whole.
          { more: true },
        ),
      );

      expect(result.current.state.name).toBe('Proposed Name');
      expect(result.current.state.servings).toBe('6');
      expect(result.current.state.difficulty).toBe(Difficulty.Medium);
      expect(result.current.state.tags).toBe('proposed');
      expect(result.current.state.steps[0]!.instruction).toBe('Proposed step');
      expect(result.current.state.ingredients).toEqual([
        expect.objectContaining({
          name: 'Olive oil',
          quantity: 2,
          unitId: 'unit-tbsp',
          itemId: 'item-oil',
        }),
      ]);
      // The status is the recipe's own: a pending edit leaves it PUBLISHED.
      expect(result.current.state.status).toBe(RecipeStatus.Published);
      // The form holds the proposed list, all of it, so its save may replace.
      expect(result.current.buildRecipeEdit().linesUnread).toBe(false);
    });

    // A save replaces the whole list with the form's, which holds one page of a
    // recipe over the limit.
    it('populateFromRecipe marks a recipe over the ingredient limit', async () => {
      const result = await filledFrom(answerOf({}, {}, { more: true }));

      expect(result.current.buildRecipeEdit().linesUnread).toBe(true);
    });
  });

  it('setDiets, setHealthGoals, setIntolerances update tags', () => {
    const { result } = renderHook(() => useRecipeForm());

    act(() => {
      result.current.setDiets([Diet.Vegan]);
      result.current.setHealthGoals([HealthGoal.HighProtein]);
      result.current.setIntolerances([Intolerance.Gluten]);
    });

    expect(result.current.state.diets).toEqual([Diet.Vegan]);
    expect(result.current.state.healthGoals).toEqual([HealthGoal.HighProtein]);
    expect(result.current.state.intolerances).toEqual([Intolerance.Gluten]);
  });
});
