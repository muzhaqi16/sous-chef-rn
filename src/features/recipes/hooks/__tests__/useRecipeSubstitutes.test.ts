import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { displayNames, type ItemNames } from '#/test-utils/builders/itemNames';
import { aPantry } from '#/test-utils/builders/pantry';
import { aRecipeAnswer } from '#/test-utils/builders/recipe';
import { namedUnit, theKitchenUnits } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderHookOnDevice,
  settled,
} from '#/test-utils/builders/renderOnDevice';
import { inLanguage } from '#/test-utils/inLanguage';
import { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import {
  DietaryAlertState,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { replaceSelectedHome } from '#store/accessors';
import { RecipeSubstitutesDocument } from '../useRecipeSubstitutes.generated';
import { useRecipeData } from '../useRecipeData';
import { useRecipeSubstitutes } from '../useRecipeSubstitutes';

const t = translateIn('recipes');

const CUP = namedUnit('cup');
const TBSP = namedUnit('tbsp');
const part = (
  id: string,
  name: string,
  value: number,
  unit: typeof CUP,
  isInPantry: boolean,
  names: ItemNames = {},
) => ({
  quantity: { value, unit },
  isInPantry,
  item: { id, name, displayNames: displayNames(names) },
});

// The person's own membership of the home, as `aHome` names it.
const DAIRY_NOTE = {
  state: DietaryAlertState.Contains,
  membership: { id: 'member-home-1' },
  restriction: {
    id: 'r-dairy',
    diet: null,
    intolerance: null,
    healthGoal: null,
    religiousDiet: null,
    item: {
      id: 'yogurt',
      name: 'yogurt',
      displayNames: displayNames({ es: 'yogur' }),
    },
    severity: RestrictionSeverity.Preference,
  },
};

const option = (
  id: string,
  parts: ReturnType<typeof part>[],
  extra: {
    scaled?: boolean;
    note?: string | null;
    alerts?: (typeof DAIRY_NOTE)[];
  } = {},
) => ({
  substitute: {
    id,
    note: extra.note ?? null,
    forQuantity: { value: 1, unit: CUP },
  },
  isScaled: extra.scaled ?? true,
  parts,
  alerts: extra.alerts ?? [],
});

const MILK_LEMON = option('s-milk-lemon', [
  part('milk', 'milk', 1, CUP, true, { es: 'leche' }),
  part('lemon', 'lemon juice', 1, TBSP, true),
]);
const YOGURT_MILK = option(
  's-yogurt',
  [
    part('plain-yogurt', 'plain yogurt', 0.75, CUP, false),
    part('milk', 'milk', 0.25, CUP, true, { es: 'leche' }),
  ],
  {
    scaled: false,
    note: 'Thicker; thin with milk.',
    alerts: [DAIRY_NOTE],
  },
);

// Curated by the cup, for the recipe's 2 tbsp of butter.
const OIL = option('s-oil', [part('oil', 'oil', 3 / 32, CUP, false)]);
const MARGARINE = option('s-margarine', [
  part('margarine', 'margarine', 1 / 8, CUP, false),
]);

/** A server that knows swaps for the buttermilk and the butter, none for the flour. */
const swapping = () =>
  new EdgeServer().answers(RecipeSubstitutesDocument, {
    recipe: {
      id: 'recipe-1',
      ingredientsConnection: {
        edges: [
          {
            node: {
              id: 'buttermilk',
              substitutes: [MILK_LEMON, YOGURT_MILK],
            },
          },
          { node: { id: 'butter', substitutes: [OIL, MARGARINE] } },
          { node: { id: 'flour', substitutes: [] } },
        ],
        pageInfo: {},
      },
    },
  });

/** The person in their home, its pantry the one shown. */
const SEED = [
  theKitchenUnits(),
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aPantry({ id: 'pantry-1', homeId: 'home-1', selected: true }),
];

/** The recipe's swaps, asked for while `wanted` is. */
function renderSwaps(server = swapping(), { wanted = true } = {}) {
  let asked = wanted;
  const rendered = renderHookOnDevice(
    () => useRecipeSubstitutes('recipe-1', asked),
    { seed: SEED, link: server.link },
  );
  const want = (next: boolean) => {
    asked = next;
    rendered.rerender({});
  };
  return { ...rendered, server, want };
}

describe('useRecipeSubstitutes', () => {
  it('words each swap: parts in the recipe amount, what the pantry holds, note and notes', async () => {
    const { result, server } = renderSwaps();
    await server.answered(RecipeSubstitutesDocument);

    expect(server.requestsFor(RecipeSubstitutesDocument)).toEqual([
      expect.objectContaining({ homeId: 'home-1', pantryId: 'pantry-1' }),
    ]);
    const [milkLemon, yogurt, ...others] =
      result.current.substitutesFor('buttermilk');
    expect(others).toEqual([]);
    expect(milkLemon).toEqual({
      id: 's-milk-lemon',
      parts: [
        {
          key: 'milk',
          text: t('recipes.substitutes.part', {
            amount: '1 cup',
            name: 'milk',
          }),
          isInPantry: true,
        },
        {
          key: 'lemon',
          text: t('recipes.substitutes.part', {
            amount: '1 tbsp',
            name: 'lemon juice',
          }),
          isInPantry: true,
        },
      ],
      stock: 'all',
      per: null,
      note: null,
      alerts: [],
    });
    expect(yogurt).toMatchObject({
      stock: 'some',
      per: '1 cup',
      note: 'Thicker; thin with milk.',
      alerts: [expect.objectContaining({ id: 'r-dairy', memberName: 'You' })],
    });
    expect(result.current.substitutesFor('flour')).toEqual([]);
  });

  it('words a part as a cook measures it, in the unit the recipe shows where that is smaller', async () => {
    const { result, server } = renderSwaps();
    await server.answered(RecipeSubstitutesDocument);

    const amounts = (shownIn?: string) =>
      result.current
        .substitutesFor('butter', shownIn)
        .flatMap(({ parts }) => parts.map(({ text }) => text));
    expect(amounts(TBSP.id)).toEqual(['1 1/2 tbsp oil', '2 tbsp margarine']);
    expect(amounts(CUP.id)).toEqual(['1 1/2 tbsp oil', '1/8 cup margarine']);
  });

  it("names a swap's foods, and one avoided, in the app's language", async () => {
    const { result, server } = renderSwaps();
    await server.answered(RecipeSubstitutesDocument);

    await inLanguage('es', () => {
      const [milkLemon, yogurt] = result.current.substitutesFor('buttermilk');
      expect(milkLemon?.parts.map(({ text }) => text)).toEqual([
        expect.stringMatching(/leche$/),
        expect.stringMatching(/lemon juice$/),
      ]);
      expect(yogurt?.alerts.map(({ what }) => what)).toEqual(['yogur']);
    });
  });

  it('asks for nothing while no row is flagged', () => {
    const { result, server } = renderSwaps(swapping(), { wanted: false });

    expect(server.requestsFor(RecipeSubstitutesDocument)).toEqual([]);
    expect(result.current.substitutesFor('buttermilk')).toEqual([]);
  });

  // A skipped read keeps its last answer, which is another household's.
  it('offers no swaps once no home is shown', async () => {
    const { result, server } = renderSwaps();
    await server.answered(RecipeSubstitutesDocument);
    expect(result.current.substitutesFor('buttermilk')).toHaveLength(2);

    act(() => {
      replaceSelectedHome(null);
    });

    expect(result.current.substitutesFor('buttermilk')).toEqual([]);
  });

  it('offers no swaps once no row is flagged', async () => {
    const { result, server, want } = renderSwaps();
    await server.answered(RecipeSubstitutesDocument);
    expect(result.current.substitutesFor('buttermilk')).toHaveLength(2);

    want(false);

    expect(result.current.substitutesFor('buttermilk')).toEqual([]);
  });

  // Both reads cache the recipe's `ingredientsConnection`, whose first page a
  // write replaces: the swaps' answer must leave the recipe's own read whole.
  it('leaves the recipe readable once its swaps land', async () => {
    const server = swapping().answers(
      GetRecipeDocument,
      aRecipeAnswer({
        id: 'recipe-1',
        name: 'Pancakes',
        lines: [
          { id: 'buttermilk', name: 'Buttermilk' },
          { id: 'flour', name: 'Flour' },
        ],
      }),
    );
    const { result } = renderHookOnDevice(
      () => ({
        swaps: useRecipeSubstitutes('recipe-1', true),
        page: useRecipeData({
          recipeId: 'recipe-1',
          hint: undefined,
          openFailure: null,
        }),
      }),
      { seed: SEED, link: server.link },
    );
    await server.answered(GetRecipeDocument);
    await server.answered(RecipeSubstitutesDocument);
    await settled();

    expect(result.current.swaps.substitutesFor('buttermilk')).toHaveLength(2);
    expect(result.current.page.error).toBeNull();
    expect(
      result.current.page.displayData?.ingredients.map(line => line.name),
    ).toEqual(['Buttermilk', 'Flour']);
  });
});
