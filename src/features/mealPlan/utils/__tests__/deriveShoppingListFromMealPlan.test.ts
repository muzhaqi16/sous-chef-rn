import {
  deriveShoppingListFromMealPlan,
  type PantryStock,
  type PlannedMeal,
} from '#features/mealPlan/utils/deriveShoppingListFromMealPlan';
import type { CollectionCoverage } from '#utils/connectionUtils';
import { AddedContext } from '#graphql/generated/schemaTypes';

/**
 * The rules here are the server's, read out of the retired
 * `MealPlanService.generateShoppingListFromMealPlan`, and, for an amount a
 * recipe does not state, the API's `recipe-ingredient-amounts` rule. Each case
 * pins one of those decisions rather than this function's preferences.
 */

let next = 0;
const mintId = () => `minted-${++next}`;
beforeEach(() => {
  next = 0;
});

const meal = (
  id: string,
  servings: number | null,
  recipe: PlannedMeal['recipe'],
): PlannedMeal => ({ id, servings, recipe });

/** The pantry as the device holds it: whole unless the test says otherwise. */
const held = (
  rows: PantryStock[],
  coverage: CollectionCoverage = 'complete',
) => ({ coverage, rows });

const base = {
  mealPlanId: 'plan-1',
  checkPantry: false,
  pantry: held([], 'none'),
  mintId,
};

describe('deriving a shopping list from a cached meal plan', () => {
  it('scales an ingredient by planned servings over recipe servings', () => {
    const meals = [
      meal('mpi-1', 4, {
        id: 'r-1',
        servings: 2,
        ingredients: [
          {
            id: 'ri-1',
            name: 'Onion',
            quantity: 3,
            isOptional: false,
            itemId: 'i-1',
            unitId: 'u-1',
          },
        ],
      }),
    ];

    const { inputs } = deriveShoppingListFromMealPlan(meals, base);

    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.quantity).toBe(6);
    expect(inputs[0]?.item).toEqual({ itemId: 'i-1' });
    expect(inputs[0]?.unit).toEqual({ id: 'u-1' });
  });

  it('takes the recipe as written when it declares no servings', () => {
    const meals = [
      meal('mpi-1', 4, {
        id: 'r-1',
        servings: 0,
        ingredients: [
          {
            id: 'ri-1',
            name: 'Onion',
            quantity: 3,
            isOptional: false,
            itemId: 'i-1',
            unitId: 'u-1',
          },
        ],
      }),
    ];

    // Dividing by the declared count would be Infinity, which is not a quantity.
    expect(
      deriveShoppingListFromMealPlan(meals, base).inputs[0]?.quantity,
    ).toBe(3);
  });

  it('merges the same item in the same unit into one line', () => {
    const meals = [
      meal('mpi-1', 1, {
        id: 'r-1',
        servings: 1,
        ingredients: [
          {
            id: 'ri-1',
            name: 'Onion',
            quantity: 2,
            isOptional: false,
            itemId: 'i-1',
            unitId: 'u-1',
          },
        ],
      }),
      meal('mpi-2', 1, {
        id: 'r-2',
        servings: 1,
        ingredients: [
          {
            id: 'ri-2',
            name: 'Onion',
            quantity: 5,
            isOptional: false,
            itemId: 'i-1',
            unitId: 'u-1',
          },
        ],
      }),
    ];

    const { inputs } = deriveShoppingListFromMealPlan(meals, base);

    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.quantity).toBe(7);
    // Provenance comes from the first occurrence, as the server's does.
    expect(inputs[0]?.recipeContext?.recipeId).toBe('r-1');
    expect(inputs[0]?.recipeContext?.recipeIngredientId).toBe('ri-1');
  });

  it('keeps the same item in a different unit as its own line', () => {
    const meals = [
      meal('mpi-1', 1, {
        id: 'r-1',
        servings: 1,
        ingredients: [
          {
            id: 'ri-1',
            name: 'Milk',
            quantity: 2,
            isOptional: false,
            itemId: 'i-1',
            unitId: 'ml',
          },
          {
            id: 'ri-2',
            name: 'Milk',
            quantity: 1,
            isOptional: false,
            itemId: 'i-1',
            unitId: 'l',
          },
        ],
      }),
    ];

    // The server converts nothing at aggregation time; two units, two rows.
    expect(deriveShoppingListFromMealPlan(meals, base).inputs).toHaveLength(2);
  });

  it('derives the rest of the plan when one meal has no cached recipe', () => {
    const meals = [
      meal('mpi-1', 1, null),
      meal('mpi-2', 1, {
        id: 'r-2',
        servings: 1,
        ingredients: [
          {
            id: 'ri-2',
            name: 'Rice',
            quantity: 1,
            isOptional: false,
            itemId: 'i-2',
            unitId: 'u-1',
          },
        ],
      }),
    ];

    const { inputs, skipped } = deriveShoppingListFromMealPlan(meals, base);

    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.item).toEqual({ itemId: 'i-2' });
    expect(skipped).toEqual([{ sourceId: 'mpi-1', reason: 'no-recipe' }]);
  });

  it('reports an ingredient with no catalog item instead of adding free text', () => {
    const meals = [
      meal('mpi-1', 1, {
        id: 'r-1',
        servings: 1,
        ingredients: [
          {
            id: 'ri-1',
            name: 'A pinch of luck',
            quantity: 1,
            isOptional: false,
            unitId: 'u-1',
          },
          {
            id: 'ri-2',
            name: 'Rice',
            quantity: 1,
            isOptional: false,
            itemId: 'i-2',
            unitId: 'u-1',
          },
        ],
      }),
    ];

    const { inputs, skipped } = deriveShoppingListFromMealPlan(meals, base);

    expect(inputs).toHaveLength(1);
    expect(skipped).toEqual([
      { sourceId: 'ri-1', reason: 'ingredient-not-in-catalog' },
    ]);
  });

  it('leaves an optional ingredient out, unreported, as the server does', () => {
    const meals = [
      meal('mpi-1', 1, {
        id: 'r-1',
        servings: 1,
        ingredients: [
          {
            id: 'ri-1',
            name: 'Flour',
            quantity: 1,
            isOptional: false,
            itemId: 'i-1',
            unitId: 'u-1',
          },
          {
            id: 'ri-2',
            name: 'Garnish',
            quantity: 1,
            isOptional: true,
            itemId: 'i-2',
            unitId: 'u-1',
          },
        ],
      }),
    ];

    const derived = deriveShoppingListFromMealPlan(meals, base);
    expect(derived.inputs.map(input => input.item.itemId)).toEqual(['i-1']);
    expect(derived.skipped).toEqual([]);
  });

  it('mints an id per line so a queued replay converges on one row', () => {
    const meals = [
      meal('mpi-1', 1, {
        id: 'r-1',
        servings: 1,
        ingredients: [
          {
            id: 'ri-1',
            name: 'Onion',
            quantity: 1,
            isOptional: false,
            itemId: 'i-1',
            unitId: 'u-1',
          },
          {
            id: 'ri-2',
            name: 'Rice',
            quantity: 1,
            isOptional: false,
            itemId: 'i-2',
            unitId: 'u-1',
          },
        ],
      }),
    ];

    expect(
      deriveShoppingListFromMealPlan(meals, base).inputs.map(i => i.id),
    ).toEqual(['minted-1', 'minted-2']);
  });

  it('marks every line with the plan and the meal it came from, as a meal-plan line', () => {
    const meals = [
      meal('mpi-1', 1, {
        id: 'r-1',
        servings: 1,
        ingredients: [
          {
            id: 'ri-1',
            name: 'Onion',
            quantity: 1,
            isOptional: false,
            itemId: 'i-1',
            unitId: 'u-1',
          },
        ],
      }),
    ];

    expect(
      deriveShoppingListFromMealPlan(meals, base).inputs[0]?.recipeContext,
    ).toEqual({
      mealPlanId: 'plan-1',
      mealPlanItemId: 'mpi-1',
      addedContext: AddedContext.FromMealPlan,
      recipeId: 'r-1',
      recipeIngredientId: 'ri-1',
    });
  });
});

describe('honouring checkPantry from cached rows', () => {
  const meals = [
    meal('mpi-1', 1, {
      id: 'r-1',
      servings: 1,
      ingredients: [
        {
          id: 'ri-1',
          name: 'Onion',
          quantity: 5,
          isOptional: false,
          itemId: 'i-1',
          unitId: 'u-1',
        },
      ],
    }),
  ];

  it('reduces the line by what the pantry already holds', () => {
    const { inputs } = deriveShoppingListFromMealPlan(meals, {
      ...base,
      checkPantry: true,
      pantry: held([{ itemId: 'i-1', unitId: 'u-1', quantity: 2 }]),
    });

    expect(inputs[0]?.quantity).toBe(3);
  });

  it('drops a line the pantry fully covers', () => {
    const { inputs, skipped } = deriveShoppingListFromMealPlan(meals, {
      ...base,
      checkPantry: true,
      pantry: held([
        { itemId: 'i-1', unitId: 'u-1', quantity: 3 },
        { itemId: 'i-1', unitId: 'u-1', quantity: 4 },
      ]),
    });

    expect(inputs).toHaveLength(0);
    expect(skipped).toEqual([
      { sourceId: 'ri-1', reason: 'covered-by-pantry' },
    ]);
  });

  it('ignores a pantry row in a different unit', () => {
    // The server matches the unit's TYPE and converts; no client field carries
    // a unit's type, so an exact-unit match under-deducts rather than guessing.
    const { inputs } = deriveShoppingListFromMealPlan(meals, {
      ...base,
      checkPantry: true,
      pantry: held([{ itemId: 'i-1', unitId: 'other', quantity: 99 }]),
    });

    expect(inputs[0]?.quantity).toBe(5);
  });

  it('says the pantry was not checked when none of it is held', () => {
    const result = deriveShoppingListFromMealPlan(meals, {
      ...base,
      checkPantry: true,
      pantry: held([], 'none'),
    });

    expect(result.pantryCheck).toBe('none');
    expect(result.inputs[0]?.quantity).toBe(5);
  });

  it('checks nothing and deducts nothing when checkPantry is off', () => {
    const result = deriveShoppingListFromMealPlan(meals, {
      ...base,
      checkPantry: false,
      pantry: held([{ itemId: 'i-1', unitId: 'u-1', quantity: 2 }]),
    });

    expect(result.pantryCheck).toBe('none');
    expect(result.inputs[0]?.quantity).toBe(5);
  });
});

// A row held is stock; a row not held is not proof of none.
describe('a pantry the device holds only part of', () => {
  const needs = (itemId: string, quantity: number) => [
    meal('mpi-1', 1, {
      id: 'r-1',
      servings: 1,
      ingredients: [
        {
          id: `ri-${itemId}`,
          name: itemId,
          quantity,
          isOptional: false,
          itemId,
          unitId: 'u-1',
        },
      ],
    }),
  ];

  it('deducts the stock it holds, and says the check was partial', () => {
    const result = deriveShoppingListFromMealPlan(needs('i-tomato', 2), {
      ...base,
      checkPantry: true,
      pantry: held(
        [{ itemId: 'i-tomato', unitId: 'u-1', quantity: 1 }],
        'partial',
      ),
    });

    expect(result.inputs.map(input => input.quantity)).toEqual([1]);
    expect(result.pantryCheck).toBe('partial');
  });

  it('lists what the held part lacks, and says the check was partial', () => {
    const result = deriveShoppingListFromMealPlan(needs('i-rice', 1), {
      ...base,
      checkPantry: true,
      pantry: held(
        [{ itemId: 'i-tomato', unitId: 'u-1', quantity: 1 }],
        'partial',
      ),
    });

    expect(result.inputs.map(input => input.item)).toEqual([
      { itemId: 'i-rice' },
    ]);
    expect(result.pantryCheck).toBe('partial');
  });

  it('leaves off what a whole pantry holds, and says the check was complete', () => {
    const result = deriveShoppingListFromMealPlan(needs('i-rice', 1), {
      ...base,
      checkPantry: true,
      pantry: held([{ itemId: 'i-rice', unitId: 'u-1', quantity: 1 }]),
    });

    expect(result.inputs).toEqual([]);
    expect(result.pantryCheck).toBe('complete');
  });

  it('lists everything from a whole pantry that is empty, checked complete', () => {
    const result = deriveShoppingListFromMealPlan(needs('i-rice', 1), {
      ...base,
      checkPantry: true,
      pantry: held([]),
    });

    expect(result.inputs).toHaveLength(1);
    expect(result.pantryCheck).toBe('complete');
  });
});

describe('an amount the recipe does not state', () => {
  const salt = (id: string, itemId: string | null = 'i-salt') => ({
    id,
    name: 'Salt',
    quantity: null,
    isOptional: false,
    itemId,
    unitId: null,
  });

  it('adds the item once, with no quantity or unit, however many meals name it', () => {
    const meals = [
      meal('mpi-1', 8, { id: 'r-1', servings: 2, ingredients: [salt('ri-1')] }),
      meal('mpi-2', 2, { id: 'r-2', servings: 2, ingredients: [salt('ri-2')] }),
    ];

    const { inputs, skipped } = deriveShoppingListFromMealPlan(meals, base);

    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.item).toEqual({ itemId: 'i-salt' });
    expect(inputs[0]).not.toHaveProperty('quantity');
    expect(inputs[0]).not.toHaveProperty('unit');
    expect(inputs[0]?.recipeContext?.recipeIngredientId).toBe('ri-1');
    expect(skipped).toEqual([]);
  });

  it('leaves the item off when the pantry holds any of it, in any unit', () => {
    const meals = [
      meal('mpi-1', 1, { id: 'r-1', servings: 1, ingredients: [salt('ri-1')] }),
    ];

    const { inputs, skipped } = deriveShoppingListFromMealPlan(meals, {
      ...base,
      checkPantry: true,
      pantry: held([{ itemId: 'i-salt', unitId: 'u-gram', quantity: 0.5 }]),
    });

    expect(inputs).toHaveLength(0);
    expect(skipped).toEqual([
      { sourceId: 'ri-1', reason: 'covered-by-pantry' },
    ]);
  });

  it('adds nothing more when another meal states an amount of the item', () => {
    const meals = [
      meal('mpi-1', 1, { id: 'r-1', servings: 1, ingredients: [salt('ri-1')] }),
      meal('mpi-2', 1, {
        id: 'r-2',
        servings: 1,
        ingredients: [
          {
            id: 'ri-2',
            name: 'Salt',
            quantity: 5,
            isOptional: false,
            itemId: 'i-salt',
            unitId: 'u-gram',
          },
        ],
      }),
    ];

    const { inputs } = deriveShoppingListFromMealPlan(meals, base);

    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.quantity).toBe(5);
  });

  it('reports one with no catalog item instead of adding free text', () => {
    const meals = [
      meal('mpi-1', 1, {
        id: 'r-1',
        servings: 1,
        ingredients: [salt('ri-1', null)],
      }),
    ];

    const { inputs, skipped } = deriveShoppingListFromMealPlan(meals, base);

    expect(inputs).toHaveLength(0);
    expect(skipped).toEqual([
      { sourceId: 'ri-1', reason: 'ingredient-not-in-catalog' },
    ]);
  });
});
