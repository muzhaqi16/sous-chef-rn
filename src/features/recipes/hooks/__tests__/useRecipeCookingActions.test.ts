import { act } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { aRecipe, type RecipeLineSeed } from '#/test-utils/builders/recipe';
import { theKitchenUnits, theReference } from '#/test-utils/builders/reference';
import { aRefusal, type AnswerOptions } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { addDaysToKey } from '#domain/dateKey';
import { onTutorialEvent, type TutorialEvent } from '#domain/tutorialEvents';
import {
  MarkRecipeAsCookedDocument,
  RecipeIngredientMatchesDocument,
  RecipeCookUsesDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  ErrorCode,
  RecipeIngredientStockState,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { toastService } from '#services/toastService';
import { todayKey } from '#utils/dateUtils';
import { isRecord } from '#utils/isRecord';
import { useRecipeCookingActions } from '../useRecipeCookingActions';
import type { CookContext } from '../useRecipeIngredientMatching';
import { RecipeSubstitutesDocument } from '../useRecipeSubstitutes.generated';

const t = translateIn('recipes');

const MINTED = /^[a-z][0-9a-z]{23,31}$/;

const RECIPE = 'recipe-1';

/** A failure the server states beside its answer. */
const FAILED = { errors: [aRefusal(TopLevelErrorCode.InternalServerError)] };

/** recipe-1, written for two, with these lines. */
const theRecipe = (...lines: RecipeLineSeed[]) =>
  aRecipe({ id: RECIPE, servings: 2, lines });

/** A line of one cup, unless it says otherwise. */
/** The unit a recipe line is in unless it says. */
const LINE_UNIT = 'cup';

const aLine = (
  id: string,
  line: Partial<Omit<RecipeLineSeed, 'id'>> = {},
): RecipeLineSeed => ({
  id,
  name: `Line ${id}`,
  quantity: 1,
  unit: LINE_UNIT,
  ...line,
});

/** The selected pantry, holding these stacks. */
const thePantry = (...items: PantryItemSeed[]) =>
  aPantry({ id: 'pantry-1', selected: true, items });

/** A stack of five pieces, unless it says otherwise. */
const aStack = (
  id: string,
  stack: Partial<Omit<PantryItemSeed, 'id'>> = {},
): PantryItemSeed =>
  aPantryItem({ id, name: `Stack ${id}`, quantity: 5, ...stack });

const HOME = aHome({ id: 'home-1', pantries: ['pantry-1'] });

/** The units the recipe, its stacks and the server's answers are stated in. */
const UNITS = theReference({
  units: [
    { id: 'unit-pc', symbol: 'pc', type: 'COUNT' },
    { id: 'unit-cup', symbol: 'cup', type: 'VOLUME' },
    { id: 'unit-tbsp', symbol: 'tbsp', type: 'VOLUME' },
    { id: 'unit-mL', symbol: 'mL', type: 'VOLUME' },
    { id: 'unit-g', symbol: 'g', type: 'WEIGHT' },
  ],
});

interface MatchSeed {
  line: string;
  /** The stack a cook draws first; none unless stated. */
  stack?: string | null;
  alternatives?: string[];
  /** Whether the pick holds all the line needs; it does when there is one. */
  available?: boolean;
  /** Every stack, in draw order, with what it holds in the line's unit: the pick's and alternatives' unless stated. */
  stacks?: { id: string; held: number | null }[];
  /** Whether the pantry covers the line once the lines before take theirs; as `available` says unless stated. */
  state?: RecipeIngredientStockState;
  amount?: number | null;
  /** The unit of the amount, by symbol; a line's default unless stated. */
  unit?: string;
}

/** The server's match for a line: two of it, from the stack named. */
const aMatch = ({
  line,
  stack = null,
  alternatives = [],
  available = stack !== null,
  amount = 2,
  unit = LINE_UNIT,
  stacks = [
    ...(stack === null
      ? []
      : [{ id: stack, held: available ? amount ?? 1 : 0 }]),
    ...alternatives.map(id => ({ id, held: 0 })),
  ],
  state = available
    ? RecipeIngredientStockState.Covered
    : RecipeIngredientStockState.Short,
}: MatchSeed) => ({
  ingredient: { id: line },
  suggestedQuantity: amount === null ? null : figure(amount, unit),
  stock: {
    state,
    stacks: stacks.map(({ id, held }) => ({
      pantryItem: { id },
      heldQuantity:
        held === null ? null : { value: held, unitId: `unit-${unit}` },
    })),
  },
});

/** `value` in the unit `symbol` names, as the server states a figure. */
const figure = (value: number, symbol: string) => ({
  value,
  unitId: `unit-${symbol}`,
  unit: { id: `unit-${symbol}` },
});

/** A row a cook recorded: what its stack gave, and what the stack holds after. */
interface UseSeed {
  stack: string;
  quantity: number;
  unit: string;
  left?: number;
}

/** A page of a cook's rows; a later page names each stack by its key alone. */
const usesPage = (
  uses: readonly UseSeed[],
  hasNextPage = false,
  later = false,
) => ({
  edges: uses.map((use, index) => ({
    node: {
      id: `use-${use.stack}-${index}`,
      quantityUsed: figure(use.quantity, use.unit),
      pantryItem: later
        ? { id: use.stack }
        : { id: use.stack, quantity: { value: use.left ?? 3 } },
    },
  })),
  pageInfo: { hasNextPage, endCursor: hasNextPage ? 'cursor-1' : null },
});

const inputOf = (variables: Record<string, unknown> | undefined) =>
  isRecord(variables?.input) ? variables.input : {};

/** The id the device minted for its cook, as the server read it. */
const cookIdOf = (variables: Record<string, unknown>): string => {
  const { id } = inputOf(variables);
  return typeof id === 'string' ? id : '';
};

interface CookAnswer {
  /** What the server could not draw, by its stack's name. */
  skipped?: readonly (string | [string, ErrorCode])[];
  /** What each stack recorded; every stack the cook named, as asked, unless stated. */
  uses?: readonly UseSeed[];
  hasNextPage?: boolean;
}

/** What the cook sent, as asked: every entry recorded what it asked of its stack. */
const askedOf = (variables: Record<string, unknown>): UseSeed[] => {
  const { ingredientsUsed } = inputOf(variables);
  return (Array.isArray(ingredientsUsed) ? ingredientsUsed : []).flatMap(
    (usage: unknown) => {
      const asked = isRecord(usage) ? usage.actualQuantity : undefined;
      const unit = isRecord(asked) ? asked.unit : undefined;
      return isRecord(usage) &&
        typeof usage.pantryItemId === 'string' &&
        isRecord(asked) &&
        typeof asked.value === 'number' &&
        isRecord(unit) &&
        typeof unit.id === 'string'
        ? [
            {
              stack: usage.pantryItemId,
              quantity: asked.value,
              unit: unit.id.replace(/^unit-/, ''),
            },
          ]
        : [];
    },
  );
};

/** A server taking each cook it is sent, as `answer` says it went. */
const taking = (
  server: EdgeServer,
  { skipped = [], uses, hasNextPage = false }: CookAnswer = {},
) =>
  server.answersFrom(MarkRecipeAsCookedDocument, variables => ({
    markRecipeAsCooked: {
      __typename: 'MarkRecipeAsCookedPayload',
      converged: false,
      recipe: { id: RECIPE, savedDetails: null },
      // Stated even when empty: left out, the SDL fills in entries.
      skippedIngredients: skipped.map(skip => {
        const [itemName, code] =
          typeof skip === 'string' ? [skip, ErrorCode.UnitInvalid] : skip;
        return { itemName, code };
      }),
      cookingLog: {
        id: cookIdOf(variables),
        pantryItemsUsedConnection: usesPage(
          uses ?? askedOf(variables),
          hasNextPage,
        ),
      },
      mealPlanItem: null,
    },
  }));

/** A server refusing each cook, naming the field at fault where `path` says. */
const refusing = (server: EdgeServer, code: ErrorCode, path?: string) =>
  server.answers(MarkRecipeAsCookedDocument, {
    markRecipeAsCooked: {
      __typename: 'ValidationError',
      code,
      issues: path === undefined ? [] : [{ path }],
    },
  });

const conflicting = (server: EdgeServer, code: ErrorCode) =>
  server.answers(MarkRecipeAsCookedDocument, {
    markRecipeAsCooked: { __typename: 'ConflictError', code },
  });

/** A server matching recipe-1's lines as stated. */
const matching = (...matches: MatchSeed[]) =>
  new EdgeServer().answers(RecipeIngredientMatchesDocument, {
    recipeIngredientMatches: matches.map(aMatch),
  });

const cooksSent = (server: EdgeServer) =>
  server.requestsFor(MarkRecipeAsCookedDocument).map(inputOf);

/** Cooking recipe-1 on a device holding `seed`, in the selected home. */
const cookingOn = (
  server: EdgeServer,
  seed: readonly Seed[],
  context: CookContext = {},
) =>
  renderHookOnDevice(
    () => useRecipeCookingActions({ recipeId: RECIPE, ...context }),
    { seed: [UNITS, HOME, ...seed], link: server.link },
  ).result;

type Cooking = ReturnType<typeof cookingOn>;
type CookInput = Parameters<Cooking['current']['handleMarkAsCooked']>[0];

/** A cook of four servings that deducts, without the review unless asked. */
const cook = (cooking: Cooking, entered: Partial<CookInput> = {}) =>
  act(() =>
    cooking.current.handleMarkAsCooked({
      servings: 4,
      shouldDeductFromPantry: true,
      useGranularDeduction: false,
      ...entered,
    }),
  );

/** A cook of four servings that asks for the review. */
const review = (cooking: Cooking, entered: Partial<CookInput> = {}) =>
  cook(cooking, { useGranularDeduction: true, ...entered });

const confirm = (cooking: Cooking) =>
  act(() => cooking.current.handleConfirmReview());

const reviewed = (cooking: Cooking) =>
  cooking.current.ingredientMatching.editableMatches;

/** The draws each cook sent. */
const drawsSent = (server: EdgeServer) =>
  cooksSent(server).map(({ ingredientsUsed }) => ingredientsUsed);

const listen = () => {
  const heard: TutorialEvent[] = [];
  const stop = onTutorialEvent(event => heard.push(event));
  return { heard, stop };
};

const success = jest.mocked(toastService.success);
const warning = jest.mocked(toastService.warning);
const info = jest.mocked(toastService.info);
const error = jest.mocked(toastService.error);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a quick cook', () => {
  it('records the cook under a minted id, drawing on the selected pantry', async () => {
    const server = taking(new EdgeServer(), {
      uses: [{ stack: 'pi-eggs', quantity: 4, unit: 'pc' }],
    });
    const cooking = cookingOn(server, [theRecipe(), thePantry()]);
    const { heard, stop } = listen();

    const outcome = await cook(cooking);
    stop();

    const [sent] = cooksSent(server);
    expect(sent).toEqual({
      id: expect.stringMatching(MINTED),
      recipeId: RECIPE,
      servingsCooked: 4,
      shouldDeductFromPantry: true,
      pantryId: 'pantry-1',
    });
    expect(outcome).toBe('done');
    expect(success).toHaveBeenCalledWith(
      'Recipe marked as cooked. Deducted from 1 pantry item.',
    );
    expect(heard).toEqual(['recipe.cooked']);
  });

  // Omitted, the server deducts from the default pantry of the default home.
  it('names no pantry when none is selected, and offers no review', async () => {
    const server = taking(new EdgeServer());
    const cooking = cookingOn(server, [theRecipe()]);

    await cook(cooking);

    expect(cooking.current.ingredientMatching.hasPantry).toBe(false);
    expect(cooksSent(server)).toEqual([
      expect.not.objectContaining({ pantryId: expect.anything() }),
    ]);
  });

  it('says the pantry was left alone when the cook deducts nothing', async () => {
    const server = taking(new EdgeServer());
    const cooking = cookingOn(server, [theRecipe(), thePantry()]);

    await cook(cooking, { shouldDeductFromPantry: false });

    expect(cooksSent(server)).toEqual([
      expect.objectContaining({ shouldDeductFromPantry: false }),
    ]);
    expect(cooksSent(server)[0]).not.toHaveProperty('pantryId');
    expect(success).toHaveBeenCalledWith('Recipe marked as cooked!');
  });

  // COOK-03: a cook states what it recorded, never what it asked for.
  it('says a deducting cook that drew on no stack left the pantry unchanged', async () => {
    const server = taking(new EdgeServer(), { uses: [] });
    const cooking = cookingOn(server, [theRecipe(), thePantry()]);

    await cook(cooking);

    expect(success).toHaveBeenCalledWith(
      "Recipe marked as cooked. Your pantry wasn't changed.",
    );
  });

  // The server names what it could not deduct; an unqualified success would
  // hide a pantry that is now wrong. The code says WHY, so a shared cause is
  // stated, and a mixed batch states none.
  it.each<[string, (string | [string, ErrorCode])[], string]>([
    [
      'names a line the server could not draw',
      [['Garlic', ErrorCode.InternalServerError]],
      'Garlic could not be deducted.',
    ],
    [
      'leaves a line stating no amount out of the others',
      [['Salt', ErrorCode.UnstatedAmount], 'Garlic'],
      'Garlic could not be deducted: its unit does not convert to the pantry stack.',
    ],
    [
      'names the cause when every skip is the same one',
      ['Garlic', 'Basil'],
      'Garlic, Basil could not be deducted: their units do not convert to the pantry stack.',
    ],
    [
      // Naming the unit cause here would be true of Garlic and false of Basil.
      'claims no cause when the causes differ',
      ['Garlic', ['Basil', ErrorCode.InternalServerError]],
      'Garlic, Basil could not be deducted.',
    ],
    [
      'caps the names and counts the rest',
      ['Garlic', 'Basil', 'Thyme', 'Sage', 'Dill'],
      'Garlic, Basil, Thyme and 2 more could not be deducted: their units do not convert to the pantry stack.',
    ],
    [
      // A blank name would read as a gap in the list; the count still covers it.
      'states the count alone when no name survives',
      ['  '],
      '1 ingredient could not be deducted: its unit does not convert to the pantry stack.',
    ],
  ])('%s', async (_label, skipped, said) => {
    const server = taking(new EdgeServer(), {
      skipped,
      uses: [{ stack: 'pi-eggs', quantity: 4, unit: 'pc' }],
    });
    const cooking = cookingOn(server, [theRecipe(), thePantry()]);

    await cook(cooking);

    expect(warning).toHaveBeenCalledWith('Recipe marked as cooked!', {
      detail: said,
    });
    expect(success).not.toHaveBeenCalled();
  });

  // "Salt, to taste" has nothing to deduct: there is nothing for the user to fix.
  it('reports a cook that skipped only lines stating no amount as a plain success', async () => {
    const server = taking(new EdgeServer(), {
      skipped: [['Salt', ErrorCode.UnstatedAmount]],
      uses: [{ stack: 'pi-eggs', quantity: 4, unit: 'pc' }],
    });
    const cooking = cookingOn(server, [theRecipe(), thePantry()]);

    await cook(cooking);

    expect(success).toHaveBeenCalledWith(
      'Recipe marked as cooked. Deducted from 1 pantry item.',
    );
    expect(warning).not.toHaveBeenCalled();
  });

  // Queued work is never described as taken by the server.
  it.each([
    [true, 'Cooked. Your pantry updates when it syncs.'],
    [false, "Cooked. It's saved when it syncs."],
  ])(
    'says a cook queued offline (deducting: %s) is saved, never done',
    async (shouldDeductFromPantry, said) => {
      const server = new EdgeServer().answers(MarkRecipeAsCookedDocument, {
        markRecipeAsCooked: null,
      });
      const cooking = cookingOn(server, [theRecipe(), thePantry()]);

      await cook(cooking, { shouldDeductFromPantry });

      expect(info).toHaveBeenCalledWith(said);
      expect(success).not.toHaveBeenCalled();
    },
  );

  it('keeps the sheet for a retry when the server refuses, naming the field', async () => {
    const server = refusing(
      new EdgeServer(),
      ErrorCode.ValidationFailed,
      'servings',
    );
    const cooking = cookingOn(server, [theRecipe(), thePantry()]);
    const { heard, stop } = listen();

    const outcome = await cook(cooking);
    stop();

    expect(outcome).toBe('retry');
    expect(error).toHaveBeenCalledWith(
      'Enter a number of servings greater than zero',
    );
    expect(success).not.toHaveBeenCalled();
    expect(heard).toEqual([]);
  });

  it('turns down a recipe that is not in the app', async () => {
    const server = taking(new EdgeServer());
    const { result } = renderHookOnDevice(
      () => useRecipeCookingActions({ recipeId: undefined }),
      { link: server.link },
    );

    await cook(result);

    expect(cooksSent(server)).toEqual([]);
    expect(error).toHaveBeenCalledWith(
      'Cannot mark external recipes as cooked. Please save the recipe first.',
    );
  });
});

describe('the review', () => {
  // `$servingsToCook` is a Float: two and a half servings is asked for as it is.
  it('asks for the draws of the servings entered, unrounded, and opens on them', async () => {
    const server = matching(
      { line: 'ing-1', stack: 'pi-1', unit: 'cup' },
      // A cook draws first the first stack whose amount the line's unit states.
      {
        line: 'ing-2',
        stacks: [
          { id: 'pi-loaf', held: null },
          { id: 'pi-sliced', held: 2 },
        ],
      },
    );
    const cooking = cookingOn(server, [
      theRecipe(
        aLine('ing-1', { name: 'Flour' }),
        aLine('ing-2', { name: 'Bread' }),
      ),
      thePantry(
        aStack('pi-1', { name: 'Bread flour' }),
        aStack('pi-loaf', { name: 'Loaf' }),
        aStack('pi-sliced', { name: 'Sliced bread' }),
      ),
    ]);

    const outcome = await review(cooking, { servings: 2.5 });

    expect(server.requestsFor(RecipeIngredientMatchesDocument)).toEqual([
      { recipeId: RECIPE, pantryId: 'pantry-1', servingsToCook: 2.5 },
    ]);
    expect(outcome).toBe('done');
    expect(cooking.current.ingredientMatching.isSheetVisible).toBe(true);
    expect(
      reviewed(cooking).map(line => [
        line.ingredient.name,
        line.selectedStack?.name,
        line.adjustedQuantity,
        line.adjustedUnitId,
      ]),
    ).toEqual([
      ['Flour', 'Bread flour', 2, 'unit-cup'],
      ['Bread', 'Sliced bread', 2, 'unit-cup'],
    ]);
  });

  // An empty stack would only fail its deduction; a line stating no amount, or
  // an optional one, waits for the cook to include it.
  it('says what the pantry covers, and includes only what it can draw', async () => {
    const server = matching(
      { line: 'ing-held', stack: 'pi-full' },
      { line: 'ing-short', stack: 'pi-some', available: false },
      { line: 'ing-empty', stack: 'pi-empty', available: false },
      { line: 'ing-none' },
      { line: 'ing-optional', stack: 'pi-full' },
      { line: 'ing-to-taste', stack: 'pi-full', amount: null },
      // Covered by two stacks together, while the review draws on one.
      {
        line: 'ing-split',
        stacks: [
          { id: 'pi-some', held: 1 },
          { id: 'pi-rest', held: 1 },
        ],
        state: RecipeIngredientStockState.Covered,
      },
      // Its stack holds it, but a line before takes that stock.
      {
        line: 'ing-taken',
        stack: 'pi-full',
        state: RecipeIngredientStockState.Short,
      },
    );
    const cooking = cookingOn(server, [
      theRecipe(
        aLine('ing-held'),
        aLine('ing-short'),
        aLine('ing-empty'),
        aLine('ing-none'),
        aLine('ing-optional', { isOptional: true }),
        aLine('ing-to-taste', { quantity: null }),
        aLine('ing-split'),
        aLine('ing-taken'),
      ),
      thePantry(
        aStack('pi-full'),
        aStack('pi-some', { quantity: 1 }),
        aStack('pi-empty', { quantity: 0 }),
        aStack('pi-rest', { quantity: 1 }),
      ),
    ]);

    await review(cooking);

    expect(
      reviewed(cooking).map(line => [line.ingredient.id, line.isIncluded]),
    ).toEqual([
      ['ing-held', true],
      ['ing-short', true],
      ['ing-empty', false],
      ['ing-none', false],
      ['ing-optional', false],
      ['ing-to-taste', false],
      ['ing-split', true],
      ['ing-taken', true],
    ]);
    expect(cooking.current.ingredientMatching.matchSummary).toEqual({
      total: 8,
      available: 3,
      partial: 3,
      missing: 2,
      included: 4,
    });
  });

  it('reads each line as the device holds it, and drops a match naming one it does not show', async () => {
    const server = matching(
      { line: 'ing-1', stack: 'pi-1' },
      { line: 'ing-9', stack: 'pi-1' },
    );
    const cooking = cookingOn(server, [
      theRecipe(aLine('ing-1', { name: 'Shallots' })),
      thePantry(aStack('pi-1')),
    ]);

    await review(cooking);

    expect(reviewed(cooking).map(line => line.ingredient.name)).toEqual([
      'Shallots',
    ]);
  });

  it('records a recipe with nothing to draw as cooked, its pantry unchanged', async () => {
    const server = taking(matching());
    const cooking = cookingOn(server, [theRecipe(), thePantry()]);

    const outcome = await review(cooking);

    expect(outcome).toBe('done');
    expect(cooking.current.ingredientMatching.isSheetVisible).toBe(false);
    expect(cooksSent(server)).toEqual([
      expect.objectContaining({ shouldDeductFromPantry: false }),
    ]);
    expect(success).toHaveBeenCalledWith(
      "Recipe marked as cooked. Your pantry wasn't changed.",
    );
  });

  // A cook that asked for the review deducts nothing unreviewed; offline the
  // read fails, and the cook sheet says so, not the review.
  it.each([
    [
      'cannot be read',
      () =>
        new EdgeServer().fails(
          RecipeIngredientMatchesDocument,
          new Error('Network request failed'),
        ),
    ],
    [
      'is answered beside a failure',
      () =>
        new EdgeServer().answers(
          RecipeIngredientMatchesDocument,
          {
            recipeIngredientMatches: [aMatch({ line: 'ing-1', stack: 'pi-1' })],
          },
          FAILED,
        ),
    ],
  ])(
    'stays open with the review off when the review %s, recording nothing',
    async (_, unread) => {
      const server = taking(unread());
      const cooking = cookingOn(server, [
        theRecipe(aLine('ing-1')),
        thePantry(aStack('pi-1')),
      ]);

      const outcome = await review(cooking);

      expect(outcome).toBe('reviewUnavailable');
      expect(cooking.current.ingredientMatching.isSheetVisible).toBe(false);
      expect(cooksSent(server)).toEqual([]);
      expect(info).not.toHaveBeenCalled();
    },
  );

  it('asks for a pantry when none is selected', async () => {
    const server = matching({ line: 'ing-1', stack: 'pi-1' });
    const cooking = cookingOn(server, [theRecipe(aLine('ing-1'))]);

    const outcome = await review(cooking);

    expect(outcome).toBe('reviewUnavailable');
    expect(server.requestsFor(RecipeIngredientMatchesDocument)).toEqual([]);
    expect(error).toHaveBeenCalledWith('Recipe or pantry not available');
  });
});

describe('confirming the review', () => {
  const TWO_LINES = [
    theRecipe(aLine('ing-1'), aLine('ing-2', { unit: 'g' })),
    thePantry(aStack('pi-1'), aStack('pi-2', { unit: { symbol: 'g' } })),
  ];
  const FIRST: MatchSeed = { line: 'ing-1', stack: 'pi-1', unit: 'cup' };
  // In the line's own unit, as the API states an amount.
  const SECOND: MatchSeed = {
    line: 'ing-2',
    stack: 'pi-2',
    amount: 3,
    unit: 'g',
  };
  const TWO_MATCHES = [FIRST, SECOND];

  it('sends one write that draws exactly the stacks stated, with the servings and note entered', async () => {
    const server = taking(matching(...TWO_MATCHES));
    const cooking = cookingOn(server, TWO_LINES);
    const { heard, stop } = listen();

    await review(cooking, { servings: 2, notes: 'Halved it' });
    await confirm(cooking);
    stop();

    const [sent] = cooksSent(server);
    expect(sent).toEqual({
      id: expect.stringMatching(MINTED),
      recipeId: RECIPE,
      pantryId: 'pantry-1',
      shouldDeductFromPantry: true,
      shouldUseExactStacks: true,
      servingsCooked: 2,
      notes: 'Halved it',
      ingredientsUsed: [
        {
          recipeIngredientId: 'ing-1',
          pantryItemId: 'pi-1',
          actualQuantity: { value: 2, unit: { id: 'unit-cup' } },
        },
        {
          recipeIngredientId: 'ing-2',
          pantryItemId: 'pi-2',
          actualQuantity: { value: 3, unit: { id: 'unit-g' } },
        },
      ],
    });
    expect(success).toHaveBeenCalledWith('Deducted 2 ingredients from pantry');
    expect(heard).toEqual(['recipe.cooked']);
    expect(cooking.current.ingredientMatching.isSheetVisible).toBe(false);
    expect(reviewed(cooking)).toEqual([]);
  });

  // "Olive oil" is served by the plain bottle and by the extra virgin stack
  // under its concept; the one the user picks is the one deducted.
  it("draws on the stack the cook picked over the server's pick", async () => {
    const server = taking(
      matching({
        line: 'ing-oil',
        stack: 'pi-oil',
        alternatives: ['pi-evoo'],
        unit: 'mL',
      }),
    );
    const cooking = cookingOn(server, [
      theRecipe(aLine('ing-oil')),
      thePantry(aStack('pi-oil'), aStack('pi-evoo')),
    ]);
    await review(cooking);

    const [line] = reviewed(cooking);
    expect(line?.stackOptions.map(stack => stack.id)).toEqual([
      'pi-oil',
      'pi-evoo',
    ]);
    act(() => {
      cooking.current.ingredientMatching.updateMatch(0, {
        selectedStack: line?.stackOptions[1] ?? null,
      });
    });
    await confirm(cooking);

    expect(drawsSent(server)).toEqual([
      [
        {
          recipeIngredientId: 'ing-oil',
          pantryItemId: 'pi-evoo',
          actualQuantity: { value: 2, unit: { id: 'unit-mL' } },
        },
      ],
    ]);
  });

  it('leaves out a line whose amount the cook cleared', async () => {
    const server = taking(matching(...TWO_MATCHES));
    const cooking = cookingOn(server, TWO_LINES);
    await review(cooking);

    act(() => {
      cooking.current.ingredientMatching.updateMatch(0, {
        adjustedQuantity: 0,
      });
    });
    await confirm(cooking);

    expect(drawsSent(server)).toEqual([
      [expect.objectContaining({ recipeIngredientId: 'ing-2' })],
    ]);
  });

  it('sends nothing when no line is left to draw, and says so', async () => {
    const server = taking(matching(FIRST));
    const cooking = cookingOn(server, TWO_LINES);
    await review(cooking);

    act(() => {
      cooking.current.ingredientMatching.updateMatch(0, {
        adjustedQuantity: 0,
      });
    });
    await confirm(cooking);

    expect(cooksSent(server)).toEqual([]);
    expect(info).toHaveBeenCalledWith('No ingredients selected for deduction');
  });

  // "Salt, to taste": held, but the recipe states no amount to deduct.
  it('holds back a line stating no amount until the cook states one', async () => {
    const server = taking(
      matching(
        { line: 'ing-1', stack: 'pi-1', amount: null },
        { line: 'ing-2', stack: 'pi-2', amount: 3 },
      ),
    );
    const cooking = cookingOn(server, TWO_LINES);
    await review(cooking);

    act(() => {
      cooking.current.ingredientMatching.updateMatch(0, { isIncluded: true });
    });
    await confirm(cooking);

    expect(drawsSent(server)).toEqual([
      [expect.objectContaining({ recipeIngredientId: 'ing-2' })],
    ]);
  });

  /** Buttermilk is out; milk and lemon juice stand in for it, both held. */
  const SWAP_SEED = [
    theRecipe(aLine('ing-flour'), aLine('ing-buttermilk')),
    thePantry(
      aStack('pi-flour'),
      aStack('stack-milk', { name: 'Whole Milk' }),
      aStack('stack-lemon', { name: 'Lemon Juice' }),
    ),
  ];

  const swapPart = (item: string, name: string, unit: string) => ({
    quantity: { value: 1, unit: { id: `unit-${unit}` } },
    isInPantry: true,
    item: { id: `item-${item}`, name },
    pantryItem: { id: `stack-${item}` },
  });

  /** The server offering milk and lemon for the buttermilk, for the recipe as written. */
  const offeringSwap = (server: EdgeServer, options: AnswerOptions = {}) =>
    server.answers(
      RecipeSubstitutesDocument,
      {
        recipe: {
          id: RECIPE,
          ingredientsConnection: {
            edges: [
              { node: { id: 'ing-flour', substitutes: [] } },
              {
                node: {
                  id: 'ing-buttermilk',
                  substitutes: [
                    {
                      substitute: { id: 's-milk-lemon' },
                      isScaled: true,
                      parts: [
                        swapPart('milk', 'Whole Milk', 'cup'),
                        swapPart('lemon', 'Lemon Juice', 'tbsp'),
                      ],
                      alerts: [],
                    },
                  ],
                },
              },
            ],
          },
        },
      },
      options,
    );

  /** A cook of four servings missing buttermilk, its swap taken. */
  async function cookWithSwap(answer: CookAnswer = {}) {
    const server = taking(
      offeringSwap(
        matching(
          { line: 'ing-flour', stack: 'pi-flour', unit: 'cup' },
          { line: 'ing-buttermilk', amount: 473, unit: 'mL' },
        ),
      ),
      answer,
    );
    const cooking = cookingOn(server, SWAP_SEED);
    await review(cooking);
    await server.answered(RecipeSubstitutesDocument);
    const [flour, buttermilk] = reviewed(cooking);
    // As the row takes a swap: in, keeping what the line was before it.
    act(() => {
      cooking.current.ingredientMatching.updateMatch(1, {
        selectedSubstitute: buttermilk?.substitutes[0] ?? null,
        isIncluded: true,
        includedBeforeSubstitute: buttermilk?.isIncluded,
      });
    });
    const taken = reviewed(cooking)[1];
    await confirm(cooking);
    return { server, flour, buttermilk, taken };
  }

  it('cooks with a swap: its parts at the amount cooked, never the ingredient', async () => {
    const { server, flour, buttermilk, taken } = await cookWithSwap();

    expect(server.requestsFor(RecipeSubstitutesDocument)).toEqual([
      expect.objectContaining({
        recipeId: RECIPE,
        homeId: 'home-1',
        pantryId: 'pantry-1',
      }),
    ]);
    expect(flour?.substitutes).toEqual([]);
    expect(buttermilk?.substitutes.map(swap => swap.label)).toEqual([
      '2 cups Whole Milk, 2 tbsp Lemon Juice',
    ]);
    // Taking the swap back puts the line out again, as it was.
    expect(taken).toMatchObject({
      selectedSubstitute: { id: 's-milk-lemon' },
      isIncluded: true,
      includedBeforeSubstitute: false,
    });
    expect(drawsSent(server)).toEqual([
      [
        {
          recipeIngredientId: 'ing-flour',
          pantryItemId: 'pi-flour',
          actualQuantity: { value: 2, unit: { id: 'unit-cup' } },
        },
        {
          recipeIngredientId: 'ing-buttermilk',
          pantryItemId: 'stack-milk',
          actualQuantity: { value: 2, unit: { id: 'unit-cup' } },
          substituteId: 's-milk-lemon',
        },
        {
          recipeIngredientId: 'ing-buttermilk',
          pantryItemId: 'stack-lemon',
          actualQuantity: { value: 2, unit: { id: 'unit-tbsp' } },
          substituteId: 's-milk-lemon',
        },
      ],
    ]);
  });

  // The server matched a stack the device does not hold: the line reads as
  // missing, so it is offered the swaps a missing line is.
  it("offers the server's swaps on a line whose matched stack the device does not hold", async () => {
    const server = offeringSwap(
      matching(
        { line: 'ing-flour', stack: 'pi-flour', unit: 'cup' },
        { line: 'ing-buttermilk', stack: 'pi-gone', amount: 473, unit: 'mL' },
      ),
    );
    const cooking = cookingOn(server, SWAP_SEED);
    await review(cooking);
    await server.answered(RecipeSubstitutesDocument);

    const [, buttermilk] = reviewed(cooking);
    expect(cooking.current.ingredientMatching.matchSummary.missing).toBe(1);
    expect(buttermilk?.substitutes.map(swap => swap.label)).toEqual([
      '2 cups Whole Milk, 2 tbsp Lemon Juice',
    ]);
  });

  it('offers no swap read beside a failure, leaving the review as it opened', async () => {
    const server = offeringSwap(
      matching(
        { line: 'ing-flour', stack: 'pi-flour', unit: 'cup' },
        { line: 'ing-buttermilk', amount: 473, unit: 'mL' },
      ),
      FAILED,
    );
    const cooking = cookingOn(server, SWAP_SEED);
    await review(cooking);
    await server.answered(RecipeSubstitutesDocument);

    expect(reviewed(cooking).map(line => line.substitutes)).toEqual([[], []]);
  });

  // A skip names the part's stack; the toast counts the ingredient it stands in for.
  it.each([
    [[], 'Deducted 2 ingredients from pantry'],
    [['Lemon Juice'], 'Deducted 1 ingredient from pantry (1 not deducted)'],
    [
      ['Whole Milk', 'Lemon Juice'],
      'Deducted 1 ingredient from pantry (1 not deducted)',
    ],
  ])(
    'counts a swap as one ingredient when the server skips %j',
    async (skipped, said) => {
      await cookWithSwap({ skipped });

      expect(success).toHaveBeenCalledWith(said);
    },
  );

  // The cook commits whole; what it reports apart are the entries no
  // conversion could take to their stack's unit, each by its stack's name.
  it.each([
    ['its stack', 'Flour'],
    // Renamed since the review read it: still counted, never hidden.
    ['no stack sent', 'Rye flour'],
  ])(
    'counts a skipped entry naming %s apart from the ones deducted',
    async (_label, skippedName) => {
      const server = taking(matching(...TWO_MATCHES), {
        skipped: [skippedName],
      });
      const cooking = cookingOn(server, [
        theRecipe(aLine('ing-1'), aLine('ing-2', { unit: 'g' })),
        thePantry(
          aStack('pi-1'),
          aStack('pi-2', { name: 'Flour', unit: { symbol: 'g' } }),
        ),
      ]);
      await review(cooking);

      await confirm(cooking);

      expect(success).toHaveBeenCalledTimes(1);
      expect(success).toHaveBeenCalledWith(
        'Deducted 1 ingredient from pantry (1 not deducted)',
      );
      expect(cooking.current.ingredientMatching.isSheetVisible).toBe(false);
    },
  );

  // The API names a skip by its stack's name alone: butter for the dough and
  // butter for the topping, drawn from two stacks named alike, are two skips.
  it.each([
    [
      ['Butter', 'Butter'],
      'Deducted 0 ingredients from pantry (2 not deducted)',
    ],
    [['Butter'], 'Deducted 1 ingredient from pantry (1 not deducted)'],
  ])(
    'counts each skip of a same-named stack against an entry of its own (%j)',
    async (skipped, said) => {
      const server = taking(matching(...TWO_MATCHES), { skipped });
      const cooking = cookingOn(server, [
        theRecipe(aLine('ing-1'), aLine('ing-2', { unit: 'g' })),
        thePantry(
          aStack('pi-1', { name: 'Butter' }),
          aStack('pi-2', { name: 'Butter', unit: { symbol: 'g' } }),
        ),
      ]);
      await review(cooking);

      await confirm(cooking);

      expect(success).toHaveBeenCalledWith(said);
    },
  );

  // Queued work is never described as taken by the server.
  it('says a cook queued offline is saved, never that it deducted', async () => {
    const server = matching(...TWO_MATCHES).answers(
      MarkRecipeAsCookedDocument,
      { markRecipeAsCooked: null },
    );
    const cooking = cookingOn(server, TWO_LINES);
    await review(cooking);

    await confirm(cooking);

    expect(info).toHaveBeenCalledWith(
      'Cooked. Your pantry updates when it syncs.',
    );
    expect(success).not.toHaveBeenCalled();
    expect(cooking.current.ingredientMatching.isSheetVisible).toBe(false);
  });

  // The app's copy for the code a refusal carries, never its `message`.
  it.each<[string, (server: EdgeServer) => EdgeServer, string]>([
    [
      'refuses it',
      server => refusing(server, ErrorCode.ValidationFailed),
      'Please check your input and try again',
    ],
    [
      'cannot be reached',
      server =>
        server.fails(
          MarkRecipeAsCookedDocument,
          new Error('Network request failed'),
        ),
      'Failed to mark recipe as cooked',
    ],
  ])(
    'keeps the review open when the server %s, saying so once',
    async (_label, failing, said) => {
      const cooking = cookingOn(failing(matching(...TWO_MATCHES)), TWO_LINES);
      await review(cooking);

      await confirm(cooking);

      expect(error.mock.calls).toEqual([[said]]);
      expect(success).not.toHaveBeenCalled();
      expect(cooking.current.ingredientMatching.isSheetVisible).toBe(true);
      expect(reviewed(cooking)).toHaveLength(2);
    },
  );
});

describe('what a reviewed cook recorded', () => {
  // COOK-03: eggs drawn by another member between the review and the cook.
  const EGGS = [
    theRecipe(aLine('ing-eggs', { unit: 'pc' })),
    thePantry(aStack('pi-eggs', { name: 'Eggs' })),
  ];
  const FOUR_EGGS: MatchSeed = {
    line: 'ing-eggs',
    stack: 'pi-eggs',
    amount: 4,
    unit: 'pc',
  };

  async function cookEggs(server: EdgeServer) {
    const cooking = cookingOn(server, EGGS);
    await review(cooking);
    await confirm(cooking);
  }

  it('COOK-03 states the 3 eggs the stack gave, never that 4 were deducted', async () => {
    await cookEggs(
      taking(matching(FOUR_EGGS), {
        uses: [{ stack: 'pi-eggs', quantity: 3, unit: 'pc', left: 0 }],
      }),
    );

    expect(success).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith('Deducted 1 ingredient from pantry', {
      detail: 'Only 3 pc Eggs was left.',
    });
  });

  it('counts a stack another use emptied, which recorded no row, as not deducted', async () => {
    await cookEggs(taking(matching(FOUR_EGGS), { uses: [] }));

    expect(success).toHaveBeenCalledWith(
      'Deducted 0 ingredients from pantry (1 not deducted)',
    );
  });

  /** A server whose cook answers one empty page, then `uses` on the next. */
  const pagingTo = (uses: UseSeed[], options: AnswerOptions = {}) => {
    const server = taking(matching(FOUR_EGGS), {
      uses: [],
      hasNextPage: true,
    });
    return server.answersFrom(
      RecipeCookUsesDocument,
      () => ({
        recipeCookingLogsConnection: {
          edges: [
            {
              node: {
                id: cookIdOf(
                  server.requestsFor(MarkRecipeAsCookedDocument)[0] ?? {},
                ),
                pantryItemsUsedConnection: usesPage(uses, false, true),
              },
            },
          ],
        },
      }),
      options,
    );
  };

  it("reads the cook's rows past its answer's first page", async () => {
    const server = pagingTo([{ stack: 'pi-eggs', quantity: 4, unit: 'pc' }]);

    await cookEggs(server);

    expect(server.requestsFor(RecipeCookUsesDocument)).toEqual([
      { recipeId: RECIPE, after: 'cursor-1', usesFirst: 100 },
    ]);
    expect(success).toHaveBeenCalledWith('Deducted 1 ingredient from pantry');
  });

  // Recorded in a unit the ask has no figure in, a draw is short only where
  // its stack ran out; a later page leaves that to the stack the review read.
  it('takes a stack a later page names, which the review read holding 5, as having given its ask', async () => {
    await cookEggs(
      pagingTo([{ stack: 'pi-eggs', quantity: 0.333, unit: 'doz' }]),
    );

    expect(warning).not.toHaveBeenCalled();
    expect(success).toHaveBeenCalledWith('Deducted 1 ingredient from pantry');
  });

  it.each([
    [
      'another cook of the recipe landed first, so its newest log is not this one',
      () =>
        taking(matching(FOUR_EGGS), {
          uses: [],
          hasNextPage: true,
        }).answers(RecipeCookUsesDocument, {
          recipeCookingLogsConnection: {
            edges: [{ node: { id: 'another-cook' } }],
          },
        }),
    ],
    [
      'a later page came beside a failure',
      () => pagingTo([{ stack: 'pi-eggs', quantity: 4, unit: 'pc' }], FAILED),
    ],
  ])('claims no outcome for rows it could not read: %s', async (_, unread) => {
    await cookEggs(unread());

    expect(success).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      'Cooked. Check your pantry for what was deducted.',
    );
  });
});

describe('skipping the review', () => {
  const ONE_LINE = [theRecipe(aLine('ing-1')), thePantry(aStack('pi-1'))];

  // The review opens with the servings and notes the cook entered; skipping it
  // cooks those, not the whole recipe without the notes.
  it('lets the server pick the stacks, for the servings and note entered', async () => {
    const server = taking(matching({ line: 'ing-1', stack: 'pi-1' }), {
      uses: [{ stack: 'pi-1', quantity: 1, unit: 'cup' }],
    });
    const cooking = cookingOn(server, ONE_LINE);
    await review(cooking, { servings: 2, notes: 'Halved it' });

    act(() => cooking.current.handleSkipReview());
    await server.answered(MarkRecipeAsCookedDocument);

    expect(cooksSent(server)).toEqual([
      {
        id: expect.stringMatching(MINTED),
        recipeId: RECIPE,
        servingsCooked: 2,
        notes: 'Halved it',
        shouldDeductFromPantry: true,
        pantryId: 'pantry-1',
      },
    ]);
    expect(success).toHaveBeenCalledWith(
      'Recipe marked as cooked. Deducted from 1 pantry item.',
    );
    expect(cooking.current.ingredientMatching.isSheetVisible).toBe(false);
  });

  it('keeps the review open when the server refuses', async () => {
    const server = refusing(
      matching({ line: 'ing-1', stack: 'pi-1' }),
      ErrorCode.ValidationFailed,
    );
    const cooking = cookingOn(server, ONE_LINE);
    await review(cooking);

    act(() => cooking.current.handleSkipReview());
    await server.answered(MarkRecipeAsCookedDocument);

    expect(cooking.current.ingredientMatching.isSheetVisible).toBe(true);
  });

  // A review with nothing to draw still records the cook, and says so.
  it('records the cook alone, saying the pantry was not changed', async () => {
    const server = taking(matching({ line: 'ing-1', stack: 'pi-1' }));
    const cooking = cookingOn(server, ONE_LINE);
    await review(cooking, { servings: 3 });

    act(() => cooking.current.handleRecordWithoutDeducting());
    await server.answered(MarkRecipeAsCookedDocument);

    expect(cooksSent(server)).toEqual([
      expect.objectContaining({
        servingsCooked: 3,
        shouldDeductFromPantry: false,
      }),
    ]);
    expect(success).toHaveBeenCalledWith(
      "Recipe marked as cooked. Your pantry wasn't changed.",
    );
    expect(cooking.current.ingredientMatching.isSheetVisible).toBe(false);
  });
});

// 6.1: the recipe's page and a planned meal open one cook; COOK-01's 2-serving
// recipe cooked for 4 proposes the same draws from either.
describe('a planned meal', () => {
  const EGGS = [
    theRecipe(aLine('ing-eggs', { unit: 'pc' })),
    thePantry(aStack('pi-eggs', { name: 'Eggs', quantity: 12 })),
  ];
  /** The plan holding the meal; landed again, it is the server's newer copy. */
  const PLAN = aMealPlan({
    id: 'plan-1',
    meals: [aPlannedMeal({ id: 'mpi-1' })],
  });
  // An edit made elsewhere left the meal at 2 as the device holds it.
  const HELD = [...EGGS, PLAN, PLAN];
  const MEAL = { id: 'mpi-1' };
  const eggsFor4 = () =>
    matching({ line: 'ing-eggs', stack: 'pi-eggs', amount: 4, unit: 'pc' });

  async function reviewedCook(seed: readonly Seed[], context?: CookContext) {
    const server = taking(eggsFor4());
    const cooking = cookingOn(server, seed, context);
    await review(cooking);
    const proposed = reviewed(cooking).map(line => [
      line.adjustedQuantity,
      line.adjustedUnitId,
      line.selectedStack?.id,
    ]);
    await confirm(cooking);
    const [sent] = cooksSent(server);
    return {
      asked: server.requestsFor(RecipeIngredientMatchesDocument),
      proposed,
      sent,
    };
  }

  it('proposes and sends the draws the recipe does, naming its meal at the version the device holds', async () => {
    const fromRecipe = await reviewedCook(EGGS);
    const fromMeal = await reviewedCook(HELD, { plannedMeal: MEAL });

    expect(fromMeal.asked).toEqual(fromRecipe.asked);
    expect(fromRecipe.proposed).toEqual([[4, 'unit-pc', 'pi-eggs']]);
    expect(fromMeal.proposed).toEqual(fromRecipe.proposed);
    expect(fromMeal.sent).toEqual({
      ...fromRecipe.sent,
      id: expect.stringMatching(MINTED),
      mealPlanItemId: 'mpi-1',
      mealPlanItemVersion: 2,
    });
    expect(fromRecipe.sent).not.toHaveProperty('mealPlanItemId');
  });

  it('completes the meal in the same write as a quick cook', async () => {
    const server = taking(new EdgeServer());
    const cooking = cookingOn(server, HELD, { plannedMeal: MEAL });

    await cook(cooking, { shouldDeductFromPantry: false });

    expect(cooksSent(server)).toEqual([
      expect.objectContaining({
        recipeId: RECIPE,
        shouldDeductFromPantry: false,
        mealPlanItemId: 'mpi-1',
        mealPlanItemVersion: 2,
      }),
    ]);
  });

  // With no version to state, the server could not judge the meal's change.
  it('sends nothing for a meal the device does not hold, and keeps the sheet', async () => {
    const server = taking(new EdgeServer());
    const cooking = cookingOn(server, EGGS, { plannedMeal: MEAL });

    expect(await cook(cooking, { shouldDeductFromPantry: false })).toBe(
      'retry',
    );

    expect(cooksSent(server)).toEqual([]);
    expect(error).toHaveBeenCalledWith('Failed to mark recipe as cooked');
    expect(success).not.toHaveBeenCalled();
  });

  it('ends the cook and shows the meal as it stands when another cook already completed it', async () => {
    const onMealChanged = jest.fn();
    const server = conflicting(eggsFor4(), ErrorCode.Conflict);
    const cooking = cookingOn(server, HELD, {
      plannedMeal: MEAL,
      onMealChanged,
    });

    // From the cook sheet, and from the review.
    expect(await cook(cooking)).toBe('done');
    await review(cooking);
    await confirm(cooking);

    expect(error).toHaveBeenLastCalledWith(
      'This meal was already cooked, so nothing more was deducted.',
    );
    expect(onMealChanged).toHaveBeenCalledTimes(2);
    expect(success).not.toHaveBeenCalled();
    // No retry can pass, so the review does not wait for one.
    expect(cooking.current.ingredientMatching.isSheetVisible).toBe(false);
  });

  it('keeps the review open when the meal changed since it was read', async () => {
    const server = conflicting(eggsFor4(), ErrorCode.VersionConflict);
    const cooking = cookingOn(server, HELD, {
      plannedMeal: MEAL,
      onMealChanged: jest.fn(),
    });
    await review(cooking);

    await confirm(cooking);

    expect(cooking.current.ingredientMatching.isSheetVisible).toBe(true);
  });

  it('sends the next cook at the version the meal has when it is sent', async () => {
    // The meal is at 3 on the server, so a cook sent at 2 is refused.
    const server = new EdgeServer().answersFrom(
      MarkRecipeAsCookedDocument,
      variables =>
        inputOf(variables).mealPlanItemVersion === 3
          ? {
              markRecipeAsCooked: {
                __typename: 'MarkRecipeAsCookedPayload',
                skippedIngredients: [],
                mealPlanItem: null,
              },
            }
          : {
              markRecipeAsCooked: {
                __typename: 'ConflictError',
                code: ErrorCode.VersionConflict,
              },
            },
    );
    const cooking = cookingOn(server, HELD, {
      plannedMeal: MEAL,
      onMealChanged: jest.fn(),
    });

    expect(await cook(cooking, { shouldDeductFromPantry: false })).toBe(
      'retry',
    );
    // The plan, read again on the conflict, brings the meal at 3.
    act(() => PLAN.land());
    expect(await cook(cooking, { shouldDeductFromPantry: false })).toBe('done');

    expect(
      cooksSent(server).map(({ mealPlanItemVersion }) => mealPlanItemVersion),
    ).toEqual([2, 3]);
  });
});

describe('without an account', () => {
  const SOON = addDaysToKey(todayKey(), 3);
  const LATER = addDaysToKey(todayKey(), 30);

  /** The phone that owns its rows, cooking `lines` as written from `stacks`. */
  function onThePhone(
    lines: readonly RecipeLineSeed[],
    stacks: readonly PantryItemSeed[],
  ) {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(
      () => ({
        cooking: useRecipeCookingActions({ recipeId: RECIPE }),
        stacks: usePantryItemsIn('pantry-1') ?? [],
      }),
      {
        seed: [
          aDeviceProfile(),
          theKitchenUnits(),
          HOME,
          theRecipe(...lines),
          thePantry(...stacks),
        ],
        link: server.link,
        realLinks: true,
      },
    );
    return {
      server,
      cooking: {
        get current() {
          return result.current.cooking;
        },
      },
      /** What each stack holds, and by when to use it. */
      held: () =>
        result.current.stacks.map(({ name, heldQuantity, expiresOn }) =>
          expiresOn ? [name, heldQuantity, expiresOn] : [name, heldQuantity],
        ),
      /** The stacks the pantry shows as used. */
      used: () =>
        result.current.stacks.flatMap(({ name, lastUsedAt }) =>
          lastUsedAt === null ? [] : [name],
        ),
    };
  }

  const line = (name: string, quantity: number | null, unit: string | null) =>
    aLine(`line-${name}`, { name, quantity, unit });
  const kept = (
    name: string,
    quantity: number,
    unit: string,
    over: Partial<PantryItemSeed> = {},
  ) =>
    aStack(`pi-${name}`, { name, quantity, unit: { symbol: unit }, ...over });
  const RICE = line('rice', 300, 'g');

  it.each<
    [
      string,
      {
        lines: RecipeLineSeed[];
        stacks: PantryItemSeed[];
        left: (string | number)[][];
        says: [message: string, more?: { detail: string }];
      },
    ]
  >([
    [
      'takes what the recipe needs, in the unit the stack is kept in',
      {
        lines: [RICE],
        stacks: [kept('Rice', 1, 'kg')],
        left: [['Rice', 0.7]],
        says: ['Deducted 1 ingredient from pantry'],
      },
    ],
    [
      'counts an amount with no unit in pieces',
      {
        lines: [line('eggs', 3, null)],
        stacks: [kept('Eggs', 12, 'pc')],
        left: [['Eggs', 9]],
        says: ['Deducted 1 ingredient from pantry'],
      },
    ],
    [
      'takes what there is when the stack holds too little, saying how much',
      {
        lines: [RICE],
        stacks: [kept('Rice', 200, 'g')],
        left: [['Rice', 0]],
        says: [
          'Deducted 1 ingredient from pantry',
          { detail: 'Only 200 g Rice was left.' },
        ],
      },
    ],
    [
      'says what was left inside a package the way the pantry shows it',
      {
        lines: [RICE],
        stacks: [
          kept('Rice', 0.25, 'bag', {
            netWeight: 1000,
            netWeightUnit: { symbol: 'g' },
            packageSize: { value: 1000, unit: 'g' },
            remaining: { value: 250, unit: 'g' },
            amountLeft: { value: 250, unit: 'g' },
          }),
        ],
        left: [['Rice', 0]],
        says: [
          'Deducted 1 ingredient from pantry',
          { detail: 'Only 250 g Rice was left.' },
        ],
      },
    ],
    [
      'leaves a stack whose unit does not compare, naming it',
      {
        lines: [line('flour', 2, 'cup')],
        stacks: [kept('Flour', 250, 'g')],
        left: [['Flour', 250]],
        says: [
          t('recipes.markedCooked'),
          {
            detail: t('recipes.markedCookedSkippedUnitNames', {
              names: 'flour',
              count: 1,
            }),
          },
        ],
      },
    ],
    [
      'names a food the pantry does not hold, and takes the rest',
      {
        lines: [
          RICE,
          line('basil', 20, 'g'),
          line('salt', null, null),
          { ...line('thyme', 5, 'g'), isOptional: true },
        ],
        stacks: [kept('Rice', 1, 'kg')],
        left: [['Rice', 0.7]],
        says: [
          t('recipes.markedCooked'),
          {
            detail: t('recipes.markedCookedSkippedNames', {
              names: 'basil',
              count: 1,
            }),
          },
        ],
      },
    ],
    [
      'uses up the package that expires first',
      {
        lines: [line('eggs', 8, 'pc')],
        stacks: [
          kept('Eggs', 18, 'pc', {
            expiresOn: SOON,
            batches: [
              aPantryItemBatch({ id: 'six', quantity: 6, expiresOn: SOON }),
              aPantryItemBatch({
                id: 'twelve',
                quantity: 12,
                expiresOn: LATER,
              }),
            ],
          }),
        ],
        left: [['Eggs', 10, LATER]],
        says: ['Deducted 1 ingredient from pantry'],
      },
    ],
  ])('a reviewed cook %s', async (_does, { lines, stacks, left, says }) => {
    const { cooking, held, used, server } = onThePhone(lines, stacks);

    await review(cooking, { servings: 2 });
    await confirm(cooking);

    expect(held()).toEqual(left);
    expect(used()).toEqual(
      stacks.flatMap(({ name, quantity }, index) =>
        left[index]?.[1] === quantity ? [] : [name],
      ),
    );
    expect([...success.mock.calls, ...warning.mock.calls]).toEqual([says]);
    // Nothing is asked of a server, or left waiting for one.
    expect(cooksSent(server)).toEqual([]);
    expect(server.requestsFor(RecipeIngredientMatchesDocument)).toEqual([]);
    expect(server.requestsFor(RecipeSubstitutesDocument)).toEqual([]);
  });

  it('does not name what the person switched off', async () => {
    const { cooking, held } = onThePhone(
      [RICE, line('flour', 2, 'cup')],
      [kept('Rice', 1, 'kg'), kept('Flour', 250, 'g')],
    );

    await review(cooking, { servings: 2 });
    act(() =>
      cooking.current.ingredientMatching.updateMatch(1, { isIncluded: false }),
    );
    await confirm(cooking);

    expect(held()).toEqual([
      ['Flour', 250],
      ['Rice', 0.7],
    ]);
    expect(success).toHaveBeenCalledWith('Deducted 1 ingredient from pantry');
  });

  it.each([
    ['asked for the cook alone', { shouldDeductFromPantry: false }],
    ['the review is skipped', { shouldDeductFromPantry: true }],
  ])(
    'is recorded with the pantry left as it was when %s',
    async (_when, input) => {
      const { cooking, held, server } = onThePhone(
        [RICE],
        [kept('Rice', 1, 'kg')],
      );

      await cook(cooking, input);

      expect(held()).toEqual([['Rice', 1]]);
      expect(success).toHaveBeenCalledWith(
        t('recipes.markedCookedNotDeducted'),
      );
      expect(info).not.toHaveBeenCalled();
      expect(cooksSent(server)).toEqual([]);
    },
  );
});
