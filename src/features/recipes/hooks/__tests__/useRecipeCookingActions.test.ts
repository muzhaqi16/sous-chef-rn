import { act, waitFor } from '@testing-library/react-native';
import { counted } from '#/test-utils/countedEvents';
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
import {
  aRecipe,
  aRecipeAnswer,
  type RecipeLineSeed,
} from '#/test-utils/builders/recipe';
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
  GetRecipeDocument,
  MarkRecipeAsCookedDocument,
  RecipeIngredientMatchesDocument,
  RecipeCookUsesDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  ErrorCode,
  ExternalSource,
  IngredientChoiceScope,
  RecipeIngredientStockState,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { recordOpenedCatalogRecipe } from '#features/recipes/store/openedCatalogRecipes';
import { recordOpenedSuggestion } from '#features/recipes/store/openedSuggestions';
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

/** The unit a recipe line is in unless it says. */
const LINE_UNIT = 'cup';

/** A line of one cup, unless it says otherwise. */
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
const THE_PANTRY = { homeId: 'home-1', pantryId: 'pantry-1' };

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
  /** The line's food; its own unless stated. */
  food?: string;
  /** Its stacks are of the food remembered for it at an earlier cook. */
  isChosen?: boolean;
}

/** The server's match for a line: two of it, from the stack named. */
const aMatch = ({
  line,
  stack = null,
  alternatives = [],
  available = stack !== null,
  amount = 2,
  unit = LINE_UNIT,
  food = `food-${line}`,
  isChosen = false,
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
  ingredient: { id: line, item: { id: `item-${line}`, rootId: food } },
  suggestedQuantity: amount === null ? null : figure(amount, unit),
  stock: {
    state,
    stacks: stacks.map(({ id, held }) => ({
      pantryItem: { id },
      heldQuantity:
        held === null ? null : { value: held, unitId: `unit-${unit}` },
      isChosen,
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
        : {
            id: use.stack,
            quantity: { value: use.left ?? 3 },
            ...(use.left !== undefined && {
              heldQuantity: { value: use.left },
            }),
          },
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

/** A server that cannot say which stacks serve the recipe. */
const unmatched = () =>
  new EdgeServer().fails(
    RecipeIngredientMatchesDocument,
    new Error('Network request failed'),
  );

/** The sheet's lines, once they are shown or can't be. */
const settledLines = (cooking: Cooking) =>
  waitFor(() => expect(cooking.current.status).not.toBe('loading'));

/** Cooking recipe-1, for four unless stated, on a device holding `seed` in the selected home. */
const cookingOn = async (
  server: EdgeServer,
  seed: readonly Seed[],
  {
    servings = 4,
    ...context
  }: Partial<Omit<CookContext, 'startedFrom'>> & { servings?: number } = {},
) => {
  const { result } = renderHookOnDevice(
    () =>
      useRecipeCookingActions({
        recipeId: RECIPE,
        servings,
        startedFrom: 'today',
        pantry: THE_PANTRY,
        ...context,
      }),
    { seed: [UNITS, HOME, ...seed], link: server.link },
  );
  await settledLines(result);
  return result;
};

type Actions = ReturnType<typeof useRecipeCookingActions>;
interface Cooking {
  readonly current: Actions;
}
type CookInput = Parameters<Actions['cook']>[0];

/** "Cooked", for four servings unless stated. */
const cook = (cooking: Cooking, entered: Partial<CookInput> = {}) =>
  act(() => cooking.current.cook({ servings: 4, ...entered }));

/** "Record without changing the pantry", for four servings unless stated. */
const recordOnly = (cooking: Cooking, entered: Partial<CookInput> = {}) =>
  act(() => cooking.current.recordOnly({ servings: 4, ...entered }));

const change = (
  cooking: Cooking,
  ...[line, made]: Parameters<Actions['change']>
) => act(() => cooking.current.change(line, made));

/** Each line's stack and amount, as the sheet shows it. */
const proposed = (cooking: Cooking) =>
  cooking.current.lines.map(({ option, amount }) => [
    option?.stack.name,
    amount?.quantity,
    amount?.unitId,
  ]);

/** The draws each cook sent. */
const drawsSent = (server: EdgeServer) =>
  cooksSent(server).map(({ ingredientsUsed }) => ingredientsUsed);

const RAN_OUT = '1 food ran out, now under Out of stock';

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

describe('a cook whose ingredients cannot be shown', () => {
  it('records the cook under a minted id, drawing on the selected pantry', async () => {
    const server = taking(unmatched(), {
      uses: [{ stack: 'pi-eggs', quantity: 4, unit: 'pc' }],
    });
    const cooking = await cookingOn(server, [theRecipe(), thePantry()]);
    const { heard, stop } = listen();

    const outcome = await cook(cooking, { notes: 'Halved it' });
    stop();

    const [sent] = cooksSent(server);
    expect(sent).toEqual({
      id: expect.stringMatching(MINTED),
      recipeId: RECIPE,
      servingsCooked: 4,
      notes: 'Halved it',
      shouldDeductFromPantry: true,
      pantryId: 'pantry-1',
    });
    expect(outcome).toBe('done');
    expect(success).toHaveBeenCalledWith(
      'Recipe marked as cooked. Deducted from 1 pantry item.',
      undefined,
    );
    expect(heard).toEqual(['recipe.cooked']);
    expect(counted('recipe_consumption_confirmed')).toEqual([
      {
        recipe_id: RECIPE,
        pantry_id: 'pantry-1',
        started_from: 'today',
        state: 'recorded',
        consumed_count: 1,
        failed_count: 0,
      },
    ]);
  });

  // Omitted, the server deducts from the default pantry of the default home.
  it('names no pantry when none is selected, and asks for no lines', async () => {
    const server = taking(new EdgeServer());
    const cooking = await cookingOn(server, [theRecipe()], {
      pantry: { homeId: 'home-1', pantryId: null },
    });

    await cook(cooking);

    expect(server.requestsFor(RecipeIngredientMatchesDocument)).toEqual([]);
    expect(cooksSent(server)).toEqual([
      expect.not.objectContaining({ pantryId: expect.anything() }),
    ]);
  });

  // COOK-03: a cook states what it recorded, never what it asked for.
  it('says a deducting cook that drew on no stack left the pantry unchanged', async () => {
    const server = taking(unmatched(), { uses: [] });
    const cooking = await cookingOn(server, [theRecipe(), thePantry()]);

    await cook(cooking);

    expect(success).toHaveBeenCalledWith(
      "Recipe marked as cooked. Your pantry wasn't changed.",
      undefined,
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
    const server = taking(unmatched(), {
      skipped,
      uses: [{ stack: 'pi-eggs', quantity: 4, unit: 'pc' }],
    });
    const cooking = await cookingOn(server, [theRecipe(), thePantry()]);

    await cook(cooking);

    expect(warning).toHaveBeenCalledWith('Recipe marked as cooked!', {
      detail: said,
    });
    expect(success).not.toHaveBeenCalled();
  });

  // "Salt, to taste" has nothing to deduct: there is nothing for the user to fix.
  it('reports a cook that skipped only lines stating no amount as a plain success', async () => {
    const server = taking(unmatched(), {
      skipped: [['Salt', ErrorCode.UnstatedAmount]],
      uses: [{ stack: 'pi-eggs', quantity: 4, unit: 'pc' }],
    });
    const cooking = await cookingOn(server, [theRecipe(), thePantry()]);

    await cook(cooking);

    expect(success).toHaveBeenCalledWith(
      'Recipe marked as cooked. Deducted from 1 pantry item.',
      undefined,
    );
    expect(warning).not.toHaveBeenCalled();
  });

  // Queued work is never described as taken by the server.
  it.each([
    ['cook', cook, 'Cooked. Your pantry updates when it syncs.'],
    ['cook alone', recordOnly, "Cooked. It's saved when it syncs."],
  ])('says a %s queued offline is saved, never done', async (_, send, said) => {
    const server = unmatched().answers(MarkRecipeAsCookedDocument, {
      markRecipeAsCooked: null,
    });
    const cooking = await cookingOn(server, [theRecipe(), thePantry()]);

    await send(cooking);

    expect(info).toHaveBeenCalledWith(said);
    expect(success).not.toHaveBeenCalled();
  });

  it('keeps the sheet for a retry when the server refuses, naming the field', async () => {
    const server = refusing(
      unmatched(),
      ErrorCode.ValidationFailed,
      'servings',
    );
    const cooking = await cookingOn(server, [theRecipe(), thePantry()]);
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
});

describe('the lines the sheet shows', () => {
  // `$servingsToCook` is a Float: two and a half servings is asked for as it is.
  it('are for the servings entered, unrounded, each with its draw', async () => {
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
    const cooking = await cookingOn(
      server,
      [
        theRecipe(
          aLine('ing-1', { name: 'Flour' }),
          aLine('ing-2', { name: 'Bread' }),
        ),
        thePantry(
          aStack('pi-1', { name: 'Bread flour' }),
          aStack('pi-loaf', { name: 'Loaf' }),
          aStack('pi-sliced', { name: 'Sliced bread' }),
        ),
      ],
      { servings: 2.5 },
    );

    expect(server.requestsFor(RecipeIngredientMatchesDocument)).toEqual([
      { recipeId: RECIPE, pantryId: 'pantry-1', servingsToCook: 2.5 },
    ]);
    expect(cooking.current.status).toBe('shown');
    expect(proposed(cooking)).toEqual([
      ['Bread flour', 2, 'unit-cup'],
      ['Sliced bread', 2, 'unit-cup'],
    ]);
  });

  // An empty stack would only fail its deduction; a line stating no amount, or
  // an optional one, waits for the cook to include it.
  it('include only what the pantry can give, and ask about the rest', async () => {
    const server = matching(
      { line: 'ing-held', stack: 'pi-full' },
      { line: 'ing-short', stacks: [{ id: 'pi-some', held: 1 }] },
      { line: 'ing-empty', stack: 'pi-empty', available: false },
      { line: 'ing-none' },
      { line: 'ing-optional', stack: 'pi-full' },
      { line: 'ing-to-taste', stack: 'pi-full', amount: null },
    );
    const cooking = await cookingOn(server, [
      theRecipe(
        aLine('ing-held'),
        aLine('ing-short'),
        aLine('ing-empty'),
        aLine('ing-none'),
        aLine('ing-optional', { isOptional: true }),
        aLine('ing-to-taste', { quantity: null }),
      ),
      thePantry(
        aStack('pi-full'),
        aStack('pi-some', { quantity: 1 }),
        aStack('pi-empty', { quantity: 0 }),
      ),
    ]);

    expect(
      cooking.current.lines.map(line => [
        line.ingredient.id,
        line.place,
        line.isIncluded,
      ]),
    ).toEqual([
      ['ing-held', 'ready', true],
      ['ing-short', 'ready', true],
      ['ing-empty', 'look', false],
      ['ing-none', 'look', false],
      ['ing-optional', 'aside', false],
      ['ing-to-taste', 'aside', false],
    ]);
  });

  it('read as the device holds the recipe, without a match naming a line it does not show', async () => {
    const server = matching(
      { line: 'ing-1', stack: 'pi-1' },
      { line: 'ing-9', stack: 'pi-1' },
    );
    const cooking = await cookingOn(server, [
      theRecipe(aLine('ing-1', { name: 'Shallots' })),
      thePantry(aStack('pi-1')),
    ]);

    expect(
      cooking.current.lines.map(({ ingredient }) => ingredient.name),
    ).toEqual(['Shallots']);
  });

  it('leave the pantry as it was when none takes anything', async () => {
    const server = taking(matching());
    const cooking = await cookingOn(server, [theRecipe(), thePantry()]);

    expect(await cook(cooking)).toBe('done');

    expect(cooksSent(server)).toEqual([
      expect.objectContaining({ shouldDeductFromPantry: false }),
    ]);
    expect(success).toHaveBeenCalledWith(
      "Recipe marked as cooked. Your pantry wasn't changed.",
    );
  });

  it.each<[string, () => EdgeServer, Seed[]?]>([
    ['cannot be read', unmatched],
    [
      'come beside a failure',
      () =>
        new EdgeServer().answers(
          RecipeIngredientMatchesDocument,
          {
            recipeIngredientMatches: [aMatch({ line: 'ing-1', stack: 'pi-1' })],
          },
          FAILED,
        ),
    ],
    [
      'are more than the device read of the recipe',
      () =>
        matching({ line: 'ing-1', stack: 'pi-1' }).answers(
          GetRecipeDocument,
          aRecipeAnswer(
            { id: RECIPE, lines: [aLine('ing-1')] },
            { more: true },
          ),
        ),
      [],
    ],
  ])(
    'are unavailable when they %s, and the server picks the stacks',
    async (_, unread, recipe = [theRecipe(aLine('ing-1'))]) => {
      const server = taking(unread());
      const cooking = await cookingOn(server, [
        ...recipe,
        thePantry(aStack('pi-1')),
      ]);

      expect(cooking.current.status).toBe('unavailable');
      expect(cooking.current.lines).toEqual([]);
      await cook(cooking);

      expect(cooksSent(server)).toEqual([
        expect.objectContaining({ shouldDeductFromPantry: true }),
      ]);
      expect(cooksSent(server)[0]).not.toHaveProperty('ingredientsUsed');
    },
  );
});

describe('a cook of the lines shown', () => {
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
    const cooking = await cookingOn(server, TWO_LINES);
    const { heard, stop } = listen();
    const hit = { provider: ExternalSource.Spoonacular, externalId: '101' };
    await recordOpenedSuggestion(
      { catalog: hit },
      { surface: 'recipes', filtered: true },
    );
    recordOpenedCatalogRecipe(hit, RECIPE);

    const outcome = await cook(cooking, { servings: 2, notes: 'Halved it' });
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
    expect(success).toHaveBeenCalledWith(
      'Deducted 2 ingredients from pantry',
      undefined,
    );
    expect(heard).toEqual(['recipe.cooked']);
    expect(outcome).toBe('done');
    expect(counted('recipe_consumption_confirmed')).toMatchObject([
      { state: 'recorded', consumed_count: 2, failed_count: 0 },
    ]);
    // The suggestion it was opened from is credited with this cook alone.
    await cook(cooking);
    expect(counted('recipe_consumption_confirmed')).toHaveLength(2);
    expect(counted('recipe_suggestion_cooked')).toEqual([
      { surface: 'recipes', filtered: true },
    ]);
  });

  it('is recorded alone, for the servings and note entered, when the pantry is to stay as it was', async () => {
    const server = taking(matching(...TWO_MATCHES));
    const cooking = await cookingOn(server, TWO_LINES);

    await recordOnly(cooking, { servings: 3, notes: 'At a friend’s' });

    expect(cooksSent(server)).toEqual([
      {
        id: expect.stringMatching(MINTED),
        recipeId: RECIPE,
        servingsCooked: 3,
        notes: 'At a friend’s',
        shouldDeductFromPantry: false,
      },
    ]);
    expect(success).toHaveBeenCalledWith(
      "Recipe marked as cooked. Your pantry wasn't changed.",
    );
  });

  // "Olive oil" is served by the plain bottle and by the extra virgin stack
  // under its concept; the one the user picks is the one deducted.
  it("draws on the stack the cook picked over the server's pick", async () => {
    const server = taking(
      matching({
        line: 'ing-oil',
        stacks: [
          { id: 'pi-oil', held: 2 },
          { id: 'pi-evoo', held: 2 },
        ],
        unit: 'mL',
      }),
    );
    const cooking = await cookingOn(server, [
      theRecipe(aLine('ing-oil')),
      thePantry(aStack('pi-oil'), aStack('pi-evoo')),
    ]);

    expect(
      cooking.current.lines[0]?.options.map(({ stack }) => stack.id),
    ).toEqual(['pi-oil', 'pi-evoo']);
    change(cooking, 'ing-oil', { stackId: 'pi-evoo' });
    await cook(cooking);

    expect(drawsSent(server)).toEqual([
      [
        {
          recipeIngredientId: 'ing-oil',
          pantryItemId: 'pi-evoo',
          actualQuantity: { value: 2, unit: { id: 'unit-mL' } },
          choice: IngredientChoiceScope.Household,
        },
      ],
    ]);
  });

  // A cook that remembers two foods for one ingredient is refused.
  it('remembers one food for two lines of an ingredient: the first picked, until the other is to be', async () => {
    const food = 'food-oil';
    const server = taking(
      matching({ line: 'ing-fry', food }, { line: 'ing-drizzle', food }),
    );
    const cooking = await cookingOn(server, [
      theRecipe(aLine('ing-fry'), aLine('ing-drizzle')),
      thePantry(aStack('pi-canola'), aStack('pi-evoo')),
    ]);

    change(cooking, 'ing-fry', { stackId: 'pi-canola' });
    change(cooking, 'ing-fry', { amount: { quantity: 1, unitId: 'unit-pc' } });
    change(cooking, 'ing-drizzle', { stackId: 'pi-evoo' });
    change(cooking, 'ing-drizzle', {
      amount: { quantity: 1, unitId: 'unit-pc' },
    });
    const reaches = () => cooking.current.lines.map(({ reach }) => reach);
    expect(reaches()).toEqual(['household', 'cook']);

    change(cooking, 'ing-drizzle', { isRemembered: true });
    expect(reaches()).toEqual(['cook', 'household']);

    // Another item picked for a line leaves it for this cook alone.
    change(cooking, 'ing-fry', { stackId: 'pi-evoo' });
    change(cooking, 'ing-fry', { stackId: 'pi-canola' });
    change(cooking, 'ing-fry', { amount: { quantity: 1, unitId: 'unit-pc' } });
    expect(reaches()).toEqual(['cook', 'household']);
    await cook(cooking);

    expect(drawsSent(server)).toEqual([
      [
        expect.objectContaining({
          pantryItemId: 'pi-canola',
          choice: IngredientChoiceScope.ThisCook,
        }),
        expect.objectContaining({
          pantryItemId: 'pi-evoo',
          choice: IngredientChoiceScope.Household,
        }),
      ],
    ]);
  });

  // The API drops a remembered food for every line of its ingredient at once.
  it.each([
    { none: ['ing-fry'], dropped: undefined },
    { none: ['ing-fry', 'ing-drizzle'], dropped: ['ing-fry', 'ing-drizzle'] },
  ])(
    'forgets the food remembered for two lines once neither takes it: none for $none',
    async ({ none, dropped }) => {
      const oil = { food: 'food-oil', stack: 'pi-evoo', isChosen: true };
      const server = taking(
        matching({ line: 'ing-fry', ...oil }, { line: 'ing-drizzle', ...oil }),
      );
      const cooking = await cookingOn(server, [
        theRecipe(aLine('ing-fry'), aLine('ing-drizzle')),
        thePantry(aStack('pi-evoo')),
      ]);

      for (const line of none) change(cooking, line, { stackId: null });
      await cook(cooking);

      expect(
        cooksSent(server).map(sent => sent.droppedChoiceIngredientIds),
      ).toEqual([dropped]);
    },
  );

  it('is edited only while what the person set differs from what the pantry proposed', async () => {
    const cooking = await cookingOn(
      matching({
        line: 'ing-1',
        stacks: [
          { id: 'pi-1', held: 2 },
          { id: 'pi-2', held: 2 },
        ],
      }),
      TWO_LINES,
    );
    const edited = (...made: Parameters<Actions['change']>[1][]) => {
      for (const each of made) change(cooking, 'ing-1', each);
      return cooking.current.isEdited;
    };

    expect(edited()).toBe(false);
    expect(edited({ stackId: 'pi-2' })).toBe(true);
    expect(edited({ stackId: 'pi-1' })).toBe(false);
    expect(edited({ amount: { quantity: 1, unitId: 'unit-cup' } })).toBe(true);
    expect(edited({ amount: { quantity: 2, unitId: 'unit-cup' } })).toBe(false);
  });

  it('leaves out a line whose amount the cook cleared', async () => {
    const server = taking(matching(...TWO_MATCHES));
    const cooking = await cookingOn(server, TWO_LINES);

    change(cooking, 'ing-1', { amount: null });
    await cook(cooking);

    expect(drawsSent(server)).toEqual([
      [expect.objectContaining({ recipeIngredientId: 'ing-2' })],
    ]);
  });

  // "Salt, to taste": held, but the recipe states no amount to deduct.
  it('holds back a line stating no amount until the cook states one', async () => {
    const server = taking(
      matching(
        { line: 'ing-1', stack: 'pi-1', amount: null },
        { line: 'ing-2', stack: 'pi-2', amount: 3 },
      ),
    );
    const cooking = await cookingOn(server, TWO_LINES);

    change(cooking, 'ing-1', { isIncluded: true });
    await cook(cooking);

    expect(drawsSent(server)).toEqual([
      [expect.objectContaining({ recipeIngredientId: 'ing-2' })],
    ]);
  });

  /** Buttermilk is out; milk and lemon juice stand in for it, both held. */
  const SWAP_SEED = [
    theKitchenUnits(),
    theRecipe(aLine('ing-flour'), aLine('ing-buttermilk')),
    thePantry(
      aStack('pi-flour'),
      aStack('stack-milk', { name: 'Whole Milk' }),
      aStack('stack-lemon', { name: 'Lemon Juice' }),
    ),
  ];

  const swapPart = (item: string, name: string, cups: number) => ({
    quantity: { value: cups, unit: { id: 'unit-cup' } },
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
                        swapPart('milk', 'Whole Milk', 1),
                        swapPart('lemon', 'Lemon Juice', 3 / 64),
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
    const cooking = await cookingOn(server, SWAP_SEED);
    await server.answered(RecipeSubstitutesDocument);
    const [flour, buttermilk] = cooking.current.lines;
    change(cooking, 'ing-buttermilk', { substituteId: 's-milk-lemon' });
    await cook(cooking);
    return { server, flour, buttermilk };
  }

  it('cooks with a swap: its parts at the amount cooked, never the ingredient', async () => {
    const { server, flour, buttermilk } = await cookWithSwap();

    expect(server.requestsFor(RecipeSubstitutesDocument)).toEqual([
      expect.objectContaining({
        recipeId: RECIPE,
        homeId: 'home-1',
        pantryId: 'pantry-1',
      }),
    ]);
    expect(flour?.substitutes).toEqual([]);
    expect(buttermilk?.substitutes.map(swap => swap.label)).toEqual([
      '2 cups Whole Milk, 1 1/2 tbsp Lemon Juice',
    ]);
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
          // Drawn as the server states it, whatever the label measures it in.
          actualQuantity: { value: 3 / 32, unit: { id: 'unit-cup' } },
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
    const cooking = await cookingOn(server, SWAP_SEED);
    await server.answered(RecipeSubstitutesDocument);

    const [, buttermilk] = cooking.current.lines;
    expect(buttermilk?.place).toBe('look');
    expect(buttermilk?.substitutes.map(swap => swap.label)).toEqual([
      '2 cups Whole Milk, 1 1/2 tbsp Lemon Juice',
    ]);
  });

  it('offers no swap read beside a failure, leaving the lines as they were', async () => {
    const server = offeringSwap(
      matching(
        { line: 'ing-flour', stack: 'pi-flour', unit: 'cup' },
        { line: 'ing-buttermilk', amount: 473, unit: 'mL' },
      ),
      FAILED,
    );
    const cooking = await cookingOn(server, SWAP_SEED);
    await server.answered(RecipeSubstitutesDocument);

    expect(cooking.current.lines.map(line => line.substitutes)).toEqual([
      [],
      [],
    ]);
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

      expect(success).toHaveBeenCalledWith(said, undefined);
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
      const cooking = await cookingOn(server, [
        theRecipe(aLine('ing-1'), aLine('ing-2', { unit: 'g' })),
        thePantry(
          aStack('pi-1'),
          aStack('pi-2', { name: 'Flour', unit: { symbol: 'g' } }),
        ),
      ]);
      await cook(cooking);

      expect(success).toHaveBeenCalledTimes(1);
      expect(success).toHaveBeenCalledWith(
        'Deducted 1 ingredient from pantry (1 not deducted)',
        undefined,
      );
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
      const cooking = await cookingOn(server, [
        theRecipe(aLine('ing-1'), aLine('ing-2', { unit: 'g' })),
        thePantry(
          aStack('pi-1', { name: 'Butter' }),
          aStack('pi-2', { name: 'Butter', unit: { symbol: 'g' } }),
        ),
      ]);
      await cook(cooking);

      expect(success).toHaveBeenCalledWith(said, undefined);
    },
  );

  // Queued work is never described as taken by the server.
  it('says a cook queued offline is saved, never that it deducted', async () => {
    const server = matching(...TWO_MATCHES).answers(
      MarkRecipeAsCookedDocument,
      { markRecipeAsCooked: null },
    );
    const cooking = await cookingOn(server, TWO_LINES);
    await cook(cooking);

    expect(info).toHaveBeenCalledWith(
      'Cooked. Your pantry updates when it syncs.',
    );
    expect(success).not.toHaveBeenCalled();
    // Nothing has said what it took.
    expect(counted('recipe_consumption_confirmed')).toEqual([
      expect.not.objectContaining({ consumed_count: expect.anything() }),
    ]);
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
    'waits for another try when the server %s, saying so once',
    async (_label, failing, said) => {
      const cooking = await cookingOn(
        failing(matching(...TWO_MATCHES)),
        TWO_LINES,
      );
      change(cooking, 'ing-1', { amount: { quantity: 1, unitId: 'unit-cup' } });

      expect(await cook(cooking)).toBe('retry');

      expect(error.mock.calls).toEqual([[said]]);
      expect(success).not.toHaveBeenCalled();
      expect(counted('recipe_consumption_confirmed')).toEqual([]);
      expect(proposed(cooking)).toEqual([
        ['Stack pi-1', 1, 'unit-cup'],
        ['Stack pi-2', 3, 'unit-g'],
      ]);
    },
  );
});

describe('what a cook recorded', () => {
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
    const cooking = await cookingOn(server, EGGS);
    await cook(cooking);
  }

  it('COOK-03 states the 3 eggs the stack gave, never that 4 were deducted', async () => {
    await cookEggs(
      taking(matching(FOUR_EGGS), {
        uses: [{ stack: 'pi-eggs', quantity: 3, unit: 'pc', left: 0 }],
      }),
    );

    expect(success).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith('Deducted 1 ingredient from pantry', {
      detail: `Only 3 pc Eggs was left. ${RAN_OUT}`,
    });
  });

  it('counts a stack another use emptied, which recorded no row, as not deducted', async () => {
    await cookEggs(taking(matching(FOUR_EGGS), { uses: [] }));

    expect(success).toHaveBeenCalledWith(
      'Deducted 0 ingredients from pantry (1 not deducted)',
      undefined,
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
    expect(success).toHaveBeenCalledWith(
      'Deducted 1 ingredient from pantry',
      undefined,
    );
  });

  // Recorded in a unit the ask has no figure in, a draw is short only where
  // its stack ran out; a later page leaves that to the stack the review read.
  it('takes a stack a later page names, which the review read holding 5, as having given its ask', async () => {
    await cookEggs(
      pagingTo([{ stack: 'pi-eggs', quantity: 0.333, unit: 'doz' }]),
    );

    expect(warning).not.toHaveBeenCalled();
    expect(success).toHaveBeenCalledWith(
      'Deducted 1 ingredient from pantry',
      undefined,
    );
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

  it('is named by its cook, at the version the device holds', async () => {
    const server = taking(eggsFor4());
    const cooking = await cookingOn(server, HELD, { plannedMeal: MEAL });

    await cook(cooking);

    expect(cooksSent(server)).toEqual([
      expect.objectContaining({
        ingredientsUsed: [
          {
            recipeIngredientId: 'ing-eggs',
            pantryItemId: 'pi-eggs',
            actualQuantity: { value: 4, unit: { id: 'unit-pc' } },
          },
        ],
        mealPlanItemId: 'mpi-1',
        mealPlanItemVersion: 2,
      }),
    ]);
  });

  it('is completed by a cook that leaves the pantry alone', async () => {
    const server = taking(eggsFor4());
    const cooking = await cookingOn(server, HELD, { plannedMeal: MEAL });

    await recordOnly(cooking);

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
    const server = taking(eggsFor4());
    const cooking = await cookingOn(server, EGGS, { plannedMeal: MEAL });

    expect(await recordOnly(cooking)).toBe('retry');

    expect(cooksSent(server)).toEqual([]);
    expect(error).toHaveBeenCalledWith('Failed to mark recipe as cooked');
    expect(success).not.toHaveBeenCalled();
  });

  // No retry can pass, so the cook ends there.
  it.each([
    ['with its lines shown', eggsFor4],
    ['with none to show', unmatched],
  ])(
    'ends the cook and shows the meal as it stands when another cook already completed it, %s',
    async (_, answering) => {
      const onMealChanged = jest.fn();
      const server = conflicting(answering(), ErrorCode.Conflict);
      const cooking = await cookingOn(server, HELD, {
        plannedMeal: MEAL,
        onMealChanged,
      });

      expect(await cook(cooking)).toBe('done');

      expect(error).toHaveBeenLastCalledWith(
        'This meal was already cooked, so nothing more was deducted.',
      );
      expect(onMealChanged).toHaveBeenCalledTimes(1);
      expect(success).not.toHaveBeenCalled();
    },
  );

  it('waits for another try when the meal changed since it was read', async () => {
    const server = conflicting(eggsFor4(), ErrorCode.VersionConflict);
    const cooking = await cookingOn(server, HELD, {
      plannedMeal: MEAL,
      onMealChanged: jest.fn(),
    });

    expect(await cook(cooking)).toBe('retry');
  });

  it('sends the next cook at the version the meal has when it is sent', async () => {
    // The meal is at 3 on the server, so a cook sent at 2 is refused.
    const server = eggsFor4().answersFrom(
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
    const cooking = await cookingOn(server, HELD, {
      plannedMeal: MEAL,
      onMealChanged: jest.fn(),
    });

    expect(await recordOnly(cooking)).toBe('retry');
    // The plan, read again on the conflict, brings the meal at 3.
    act(() => PLAN.land());
    expect(await recordOnly(cooking)).toBe('done');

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
        cooking: useRecipeCookingActions({
          recipeId: RECIPE,
          servings: 2,
          startedFrom: 'plan',
          pantry: THE_PANTRY,
        }),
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
          { detail: `Only 200 g Rice was left. ${RAN_OUT}` },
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
          { detail: `Only 250 g Rice was left. ${RAN_OUT}` },
        ],
      },
    ],
    [
      'says what was left of a package of no known size as a fraction',
      {
        lines: [line('rice', 2, 'bag')],
        stacks: [kept('Rice', 0.906, 'bag')],
        left: [['Rice', 0]],
        says: [
          'Deducted 1 ingredient from pantry',
          { detail: `Only 7/8 bag Rice was left. ${RAN_OUT}` },
        ],
      },
    ],
    [
      'says once how many foods it finished, but one held in another row',
      {
        lines: [
          line('eggs', 3, 'pc'),
          line('flour', 200, 'g'),
          line('milk', 1, 'cup'),
          RICE,
        ],
        stacks: [
          kept('Eggs', 3, 'pc'),
          kept('Flour', 200, 'g'),
          kept('Milk', 1, 'cup'),
          kept('Rice', 300, 'g'),
          kept('milk', 2, 'bottle'),
        ],
        left: [
          ['Eggs', 0],
          ['Flour', 0],
          ['Milk', 0],
          ['Rice', 0],
          ['milk', 2],
        ],
        says: [
          'Deducted 4 ingredients from pantry',
          { detail: '3 foods ran out, now under Out of stock' },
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
  ])('a cook %s', async (_does, { lines, stacks, left, says }) => {
    const { cooking, held, used, server } = onThePhone(lines, stacks);

    await cook(cooking, { servings: 2 });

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

    change(cooking, 'line-flour', { isIncluded: false });
    await cook(cooking, { servings: 2 });

    expect(held()).toEqual([
      ['Flour', 250],
      ['Rice', 0.7],
    ]);
    expect(success).toHaveBeenCalledWith(
      'Deducted 1 ingredient from pantry',
      undefined,
    );
  });

  it('is recorded alone with the pantry left as it was', async () => {
    const { cooking, held, server } = onThePhone(
      [RICE],
      [kept('Rice', 1, 'kg')],
    );

    await recordOnly(cooking);

    expect(held()).toEqual([['Rice', 1]]);
    expect(success).toHaveBeenCalledWith(t('recipes.markedCookedNotDeducted'));
    expect(info).not.toHaveBeenCalled();
    expect(counted('recipe_consumption_confirmed')).toMatchObject([
      { started_from: 'plan', state: 'recorded', consumed_count: 0 },
    ]);
    expect(cooksSent(server)).toEqual([]);
  });
});
