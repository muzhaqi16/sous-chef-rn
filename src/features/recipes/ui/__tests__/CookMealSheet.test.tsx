import React, { useState } from 'react';
import {
  fireEvent,
  screen,
  userEvent,
  waitFor,
  within,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { aRecipe, type RecipeLineSeed } from '#/test-utils/builders/recipe';
import { theKitchenUnits, unitIdOf } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { Text } from '#components/atoms/Text';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import {
  MarkRecipeAsCookedDocument,
  RecipeIngredientMatchesDocument,
} from '#features/recipes/graphql/recipe.generated';
import { RecipeSubstitutesDocument } from '#features/recipes/hooks/useRecipeSubstitutes.generated';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { recipesTestIDs } from '#features/recipes/testIDs';
import {
  ErrorCode,
  IngredientChoiceScope,
  RecipeIngredientStockState,
} from '#graphql/generated/schemaTypes';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { requirePlatform } from '#platform/install';
import { toastService } from '#services/toastService';
import { CookMealSheet } from '../CookMealSheet';

const t = translateIn('recipes');

const MEAL = {
  id: 'meal-1',
  recipeId: 'recipe-1',
  recipeName: 'Curry',
  defaultServings: 4,
  startedFrom: 'today' as const,
};

/** The day's meal, whose sheet closes once it is cooked, over the pantry. */
function PlannedCurry() {
  const [isOpen, setIsOpen] = useState(true);
  const stacks = usePantryItemsIn('pantry-1') ?? [];
  return (
    <>
      {stacks.map(({ id, name, heldQuantity }) => (
        <Text key={id} role="body" testID={`held-${name}`}>
          {String(heldQuantity)}
        </Text>
      ))}
      <CookMealSheet
        visible={isOpen}
        meal={MEAL}
        onClose={() => setIsOpen(false)}
        onMealChanged={() => undefined}
      />
    </>
  );
}

const line = (
  name: string,
  quantity: number | null,
  unit: string | null,
): RecipeLineSeed => ({ id: name, name, quantity, unit });

const stack = (
  name: string,
  quantity: number,
  symbol: string,
  over: Partial<PantryItemSeed> = {},
) =>
  aPantryItem({
    id: `pi-${name}`,
    name,
    quantity,
    unit: symbol === 'bag' ? { symbol, type: 'COUNT' } : { symbol },
    ...over,
  });

/** The sheet over a pantry of `stacks`, for a curry of `lines` written for four. */
async function openSheet(
  lines: readonly RecipeLineSeed[],
  stacks: readonly PantryItemSeed[],
  { who = aDeviceProfile(), server }: { who?: Seed; server?: EdgeServer } = {},
) {
  renderOnDevice(<PlannedCurry />, {
    seed: [
      who,
      theKitchenUnits(),
      aHome({ id: 'home-1', pantries: ['pantry-1'] }),
      aRecipe({ id: 'recipe-1', name: 'Curry', servings: 4, lines }),
      aPantry({ id: 'pantry-1', selected: true, items: stacks }),
      aMealPlan({ id: 'plan-1', meals: [aPlannedMeal({ id: 'meal-1' })] }),
    ],
    link: (server ?? new EdgeServer()).link,
    realLinks: !server,
  });
  await waitFor(() => expect(cooked()).toBeEnabled());
}

const cooked = () => screen.getByTestId(recipesTestIDs.cookConfirm);
const press = (testID: string) =>
  userEvent.setup().press(screen.getByTestId(testID));
const row = (name: string) =>
  within(screen.getByTestId(recipesTestIDs.cookLine(name)));
const held = (name: string) => screen.getByTestId(`held-${name}`);

/** Opens the folded ingredients, then the one named. */
async function openReady(count: number, name: string) {
  const user = userEvent.setup();
  await user.press(screen.getByText(t('cookSheet.ready', { count })));
  await user.press(row(name).getByRole('button'));
}

/** Picks the pantry's `name` for the rice, whose line is open. */
async function pickItem(name: string) {
  await press(recipesTestIDs.cookChooseItem('rice'));
  await userEvent
    .setup()
    .press(
      within(
        await screen.findByTestId(recipesTestIDs.cookItem(`pi-${name}`)),
      ).getByRole('button'),
    );
}

const takes = (amount: string, name: string) =>
  t('cookSheet.takes', { amount, name });

const isClosed = () =>
  waitFor(() =>
    expect(screen.queryByTestId(recipesTestIDs.cookConfirm)).toBeNull(),
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('the cook sheet', () => {
  it('asks about the one ingredient of nine it cannot match, and cooks the rest untouched', async () => {
    const eight = [
      'rice',
      'onion',
      'garlic',
      'lime',
      'tofu',
      'peas',
      'oil',
      'chili',
    ];
    await openSheet(
      [...eight, 'coconut milk'].map(name => line(name, 100, 'g')),
      eight.map(name => stack(name, 1000, 'g')),
    );

    expect(
      row('coconut milk').getByText(
        t('cookSheet.notInPantry', { amount: '100 g' }),
      ),
    ).toBeVisible();
    expect(screen.queryByTestId(recipesTestIDs.cookLine('rice'))).toBeNull();
    expect(screen.getByText(t('cookSheet.ready', { count: 8 }))).toBeVisible();
    await press(recipesTestIDs.cookConfirm);

    await isClosed();
    for (const name of eight) expect(held(name)).toHaveTextContent('900');
  });

  it('shows three questions, and the rest when asked', async () => {
    await openSheet(
      ['a', 'b', 'c', 'd', 'e'].map(name => line(name, 100, 'g')),
      [],
    );
    expect(screen.queryByTestId(recipesTestIDs.cookLine('d'))).toBeNull();

    await userEvent
      .setup()
      .press(screen.getByText(t('cookSheet.showMore', { count: 2 })));

    expect(screen.getByTestId(recipesTestIDs.cookLine('e'))).toBeVisible();
    expect(
      screen.queryByText(t('cookSheet.showMore', { count: 2 })),
    ).toBeNull();
  });

  it('keeps an amount entered when the servings change, and scales the others', async () => {
    await openSheet(
      [line('rice', 300, 'g'), line('lentils', 300, 'g')],
      [stack('rice', 1000, 'g'), stack('lentils', 1000, 'g')],
    );
    await openReady(2, 'rice');

    fireEvent.changeText(
      screen.getByTestId(recipesTestIDs.cookLineAmount('rice')),
      '200',
    );
    fireEvent.changeText(screen.getByTestId(recipesTestIDs.cookServings), '2');

    expect(row('rice').getByText(takes('200 g', 'rice'))).toBeVisible();
    expect(row('lentils').getByText(takes('150 g', 'lentils'))).toBeVisible();
    await press(recipesTestIDs.cookConfirm);

    await isClosed();
    expect(held('rice')).toHaveTextContent('800');
    expect(held('lentils')).toHaveTextContent('850');
  });

  it('scales to servings typed as a fraction, with an amount of three decimals', async () => {
    await openSheet([line('rice', 100, 'g')], [stack('rice', 1000, 'g')]);
    await openReady(1, 'rice');

    fireEvent.changeText(
      screen.getByTestId(recipesTestIDs.cookServings),
      '1 1/3',
    );

    expect(
      screen.getByTestId(recipesTestIDs.cookLineAmount('rice')),
    ).toHaveDisplayValue('33.333');
  });

  it('takes nothing for an amount cleared, and keeps a half-typed one in the field', async () => {
    await openSheet([line('rice', 300, 'g')], [stack('rice', 1000, 'g')]);
    await openReady(1, 'rice');
    const field = screen.getByTestId(recipesTestIDs.cookLineAmount('rice'));

    fireEvent.changeText(field, '');
    expect(row('rice').getByText(t('cookSheet.takesNothing'))).toBeVisible();

    fireEvent.changeText(field, '1.');
    expect(field).toHaveDisplayValue('1.');
    expect(row('rice').getByText(takes('1 g', 'rice'))).toBeVisible();
  });

  it.each([
    ['a quarter', 1, 'quarter', '1/4 bag', '0.75'],
    ['one of several', 3, 'one', '1 bag', '2'],
    ['the rest', 0.906, 'all', '7/8 bag', '0'],
  ] as const)(
    'takes %s of a package whose size nobody knows, as its row reads',
    async (_part, bags, share, words, left) => {
      await openSheet([line('rice', 2, 'cup')], [stack('rice', bags, 'bag')]);
      expect(
        row('rice').getByText(
          t('cookSheet.howMuch', { amount: '2 cups', name: 'rice' }),
        ),
      ).toBeVisible();

      await press(recipesTestIDs.cookShare('rice', share));
      expect(row('rice').getByText(takes(words, 'rice'))).toBeVisible();
      await press(recipesTestIDs.cookConfirm);

      await isClosed();
      expect(held('rice')).toHaveTextContent(left);
    },
  );

  it('takes an optional ingredient only while an amount of it is picked', async () => {
    const left = t('cookSheet.optionalNotTaken');
    await openSheet(
      [{ ...line('rice', 2, 'cup'), isOptional: true }],
      [stack('rice', 1, 'bag')],
    );
    const user = userEvent.setup();
    await user.press(screen.getByText(t('cookSheet.otherIngredients')));
    await user.press(row('rice').getByRole('button'));
    expect(row('rice').getByText(left)).toBeVisible();

    await press(recipesTestIDs.cookShare('rice', 'quarter'));
    expect(row('rice').getByText(takes('1/4 bag', 'rice'))).toBeVisible();

    await press(recipesTestIDs.cookShare('rice', 'quarter'));
    expect(row('rice').getByText(left)).toBeVisible();
  });

  it('takes more of several packages by the count typed', async () => {
    await openSheet([line('rice', 2, 'cup')], [stack('rice', 3, 'bag')]);

    fireEvent.changeText(
      screen.getByTestId(recipesTestIDs.cookLineAmount('rice')),
      '2',
    );
    expect(row('rice').getByText(takes('2 bags', 'rice'))).toBeVisible();
    await press(recipesTestIDs.cookConfirm);

    await isClosed();
    expect(held('rice')).toHaveTextContent('1');
  });

  describe('once the size of a package is entered', () => {
    const enterSize = async (size: string, unit: string) => {
      await press(recipesTestIDs.cookEnterSize('rice'));
      fireEvent.changeText(screen.getByTestId(pantryTestIDs.sizeInput), size);
      fireEvent.changeText(screen.getByTestId(pantryTestIDs.sizeUnit), unit);
      await press(pantryTestIDs.sizeSave);
    };
    const openBag = (over: Parameters<typeof openSheet>[2] = {}) =>
      openSheet([line('rice', 30, 'g')], [stack('rice', 1, 'bag')], over);
    /** An account whose server reads "sack" as the bag the device holds. */
    const knowingSacks = () => ({
      who: anAccount({ id: 'user-1' }),
      server: new EdgeServer()
        .answers(RecipeIngredientMatchesDocument, {
          recipeIngredientMatches: [
            {
              ingredient: { id: 'rice', item: null },
              suggestedQuantity: { value: 30, unitId: unitIdOf('g') },
              stock: {
                state: RecipeIngredientStockState.Uncertain,
                stacks: [
                  {
                    pantryItem: { id: 'pi-rice' },
                    heldQuantity: null,
                    estimatedUse: null,
                    isChosen: false,
                  },
                ],
              },
            },
          ],
        })
        .answers(GetUnitBySymbolDocument, {
          unitBySymbol: { id: unitIdOf('bag') },
        }),
    });

    it("takes the recipe's amount", async () => {
      await openBag();

      await enterSize('200', 'g');

      expect(await screen.findByText(takes('30 g', 'rice'))).toBeVisible();
      await press(recipesTestIDs.cookConfirm);
      await isClosed();
      expect(held('rice')).toHaveTextContent('0.85');
    });

    it('keeps a share picked before, saying what it comes to', async () => {
      await openBag();
      await press(recipesTestIDs.cookShare('rice', 'quarter'));

      await enterSize('200', 'g');

      expect(
        await screen.findByText(
          t('cookSheet.takesInside', {
            amount: '1/4 bag',
            inside: '50 g',
            name: 'rice',
          }),
        ),
      ).toBeVisible();
      expect(
        screen.getByTestId(recipesTestIDs.cookShare('rice', 'quarter')),
      ).toBeSelected();

      // Pressed again, the share gives way to the recipe's amount.
      await press(recipesTestIDs.cookShare('rice', 'quarter'));
      expect(row('rice').getByText(takes('30 g', 'rice'))).toBeVisible();
    });

    it('takes an amount typed over a share, in the field as it is typed', async () => {
      await openBag();
      await press(recipesTestIDs.cookShare('rice', 'quarter'));
      await enterSize('200', 'g');
      const field = await screen.findByTestId(
        recipesTestIDs.cookLineAmount('rice'),
      );

      fireEvent.changeText(field, '4.');

      expect(field).toHaveDisplayValue('4.');
      expect(row('rice').getByText(takes('4 g', 'rice'))).toBeVisible();
    });

    it.each([
      ['the device reads', 'pc', () => ({})],
      ['only the API reads', 'sack', knowingSacks],
    ])(
      'is refused as a count %s, until the unit weighs or measures',
      async (_from, unit, on) => {
        await openBag(on());

        await enterSize('6', unit);

        expect(
          await screen.findByText(translateIn('pantry')('holds.measure')),
        ).toBeVisible();
        fireEvent.changeText(screen.getByTestId(pantryTestIDs.sizeUnit), 'g');
        await waitFor(() =>
          expect(
            screen.queryByText(translateIn('pantry')('holds.measure')),
          ).toBeNull(),
        );
      },
    );
  });

  it('takes an item picked for what is missing, with nothing to remember it by', async () => {
    await openSheet([line('rice', 300, 'g')], [stack('Arborio', 1000, 'g')]);

    await pickItem('Arborio');
    expect(row('rice').getByText(takes('300 g', 'Arborio'))).toBeVisible();
    expect(
      screen.queryByTestId(recipesTestIDs.cookUseNextTime('rice')),
    ).toBeNull();
    await press(recipesTestIDs.cookConfirm);

    await isClosed();
    expect(held('Arborio')).toHaveTextContent('700');
  });

  it('records the meal and leaves the pantry as it was', async () => {
    await openSheet([line('rice', 300, 'g')], [stack('rice', 1000, 'g')]);

    await press(recipesTestIDs.cookRecordOnly);

    await isClosed();
    expect(held('rice')).toHaveTextContent('1000');
    expect(toastService.success).toHaveBeenCalledWith(
      t('recipes.markedCookedNotDeducted'),
    );
  });

  // Text nobody can read must not cook the servings planned.
  it.each(['1 1/', '3/0', '0'])(
    'refuses %s servings on the field',
    async refused => {
      await openSheet([line('rice', 300, 'g')], [stack('rice', 1000, 'g')]);

      fireEvent.changeText(
        screen.getByTestId(recipesTestIDs.cookServings),
        refused,
      );
      await press(recipesTestIDs.cookConfirm);

      expect(await screen.findByText(t('errors.field.servings'))).toBeVisible();
      expect(held('rice')).toHaveTextContent('1000');
    },
  );
});

describe('the cook sheet, with an account', () => {
  const ME = anAccount({ id: 'user-1' });
  const RICE = line('rice', 300, 'g');
  const TWO_BAGS = [stack('basmati', 1000, 'g'), stack('jasmine', 1000, 'g')];

  const grams = (value: number) => ({ value, unitId: unitIdOf('g') });

  /** A server that draws 75 g of rice a serving from the first of `stacks`, each holding a kilo. */
  const matching = (
    stacks: readonly string[] = ['basmati', 'jasmine'],
    isChosen = false,
  ) =>
    new EdgeServer().answersFrom(
      RecipeIngredientMatchesDocument,
      ({ servingsToCook }) => ({
        recipeIngredientMatches: [
          {
            ingredient: { id: 'rice', item: null },
            suggestedQuantity: grams(75 * Number(servingsToCook)),
            stock: {
              state:
                stacks.length > 0
                  ? RecipeIngredientStockState.Covered
                  : RecipeIngredientStockState.Short,
              stacks: stacks.map(name => ({
                pantryItem: { id: `pi-${name}` },
                heldQuantity: grams(1000),
                estimatedUse: null,
                isChosen,
              })),
            },
          },
        ],
      }),
    );

  it('stays as it was entered when the cook is refused', async () => {
    const server = matching().answers(MarkRecipeAsCookedDocument, {
      markRecipeAsCooked: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        issues: [],
      },
    });
    await openSheet([RICE], TWO_BAGS, { who: ME, server });
    await openReady(1, 'rice');
    await userEvent
      .setup()
      .press(row('rice').getByRole('button', { name: /^jasmine/ }));
    fireEvent.changeText(screen.getByTestId(recipesTestIDs.cookServings), '3');
    await waitFor(() => expect(cooked()).toBeEnabled());

    await press(recipesTestIDs.cookConfirm);
    await server.answered(MarkRecipeAsCookedDocument);

    expect(toastService.error).toHaveBeenCalled();
    expect(row('rice').getByText(takes('225 g', 'jasmine'))).toBeVisible();
    expect(screen.getByTestId(recipesTestIDs.cookServings)).toHaveDisplayValue(
      '3',
    );
  });

  it('reads as it was confirmed until the cook is answered', async () => {
    const server = matching(['basmati'])
      .answers(MarkRecipeAsCookedDocument, { markRecipeAsCooked: null })
      .holds(MarkRecipeAsCookedDocument);
    await openSheet([RICE], [stack('basmati', 300, 'g')], { who: ME, server });
    await openReady(1, 'rice');

    await press(recipesTestIDs.cookConfirm);
    await server.receives(MarkRecipeAsCookedDocument);

    expect(held('basmati')).toHaveTextContent('0');
    expect(row('rice').getByText(takes('300 g', 'basmati'))).toBeVisible();
    await server.release(MarkRecipeAsCookedDocument);
    await isClosed();
  });

  it('keeps the lines last read, at the servings entered, when the pantry cannot be read again', async () => {
    const outdated = t('cookSheet.outdated');
    const server = matching().answers(MarkRecipeAsCookedDocument, {
      markRecipeAsCooked: null,
    });
    const refuse = () =>
      server.fails(
        RecipeIngredientMatchesDocument,
        new Error('Network request failed'),
      );
    const enterServings = (servings: string) =>
      fireEvent.changeText(
        screen.getByTestId(recipesTestIDs.cookServings),
        servings,
      );
    await openSheet([RICE], TWO_BAGS, { who: ME, server });
    await openReady(1, 'rice');
    await userEvent
      .setup()
      .press(row('rice').getByRole('button', { name: /^jasmine/ }));

    refuse();
    enterServings('2');
    expect(await screen.findByText(outdated)).toBeVisible();
    expect(row('rice').getByText(takes('150 g', 'jasmine'))).toBeVisible();

    server.recovers(RecipeIngredientMatchesDocument);
    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await waitFor(() => expect(screen.queryByText(outdated)).toBeNull());

    refuse();
    enterServings('3');
    expect(await screen.findByText(outdated)).toBeVisible();
    await press(recipesTestIDs.cookConfirm);
    await isClosed();
    expect(
      server.requestsFor(MarkRecipeAsCookedDocument)[0]?.input,
    ).toHaveProperty('ingredientsUsed', [
      expect.objectContaining({
        pantryItemId: 'pi-jasmine',
        actualQuantity: { value: 225, unit: { id: unitIdOf('g') } },
      }),
    ]);
  });

  it('says when it cannot show the ingredients, aloud too, and still cooks', async () => {
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');
    const server = new EdgeServer()
      .fails(
        RecipeIngredientMatchesDocument,
        new Error('Network request failed'),
      )
      .answers(MarkRecipeAsCookedDocument, { markRecipeAsCooked: null });
    await openSheet([RICE], TWO_BAGS, { who: ME, server });

    expect(
      screen.getByTestId(recipesTestIDs.cookReviewUnavailable),
    ).toHaveTextContent(t('cookSheet.unavailable'));
    expect(announce).toHaveBeenCalledWith(t('cookSheet.unavailable'));
    await press(recipesTestIDs.cookConfirm);

    await isClosed();
    expect(toastService.info).toHaveBeenCalledWith(t('recipes.cookedQueued'));
  });

  it('offers a swap for what is missing, and takes it back on a second press', async () => {
    const swap = (id: string, name: string) => ({
      substitute: { id },
      isScaled: true,
      parts: [
        {
          quantity: { value: 200, unit: { id: unitIdOf('g') } },
          isInPantry: true,
          item: { id: `item-${name}`, name },
          pantryItem: { id: `pi-${name}` },
        },
      ],
      alerts: [],
    });
    const server = matching([]).answers(RecipeSubstitutesDocument, {
      recipe: {
        id: 'recipe-1',
        ingredientsConnection: {
          edges: [
            {
              node: {
                id: 'rice',
                substitutes: [
                  swap('swap-1', 'quinoa'),
                  swap('swap-used-up', 'farro'),
                ],
              },
            },
          ],
        },
      },
    });
    await openSheet(
      [RICE],
      [stack('quinoa', 500, 'g'), stack('farro', 0, 'g')],
      { who: ME, server },
    );
    await server.answered(RecipeSubstitutesDocument);
    expect(
      screen.queryByTestId(recipesTestIDs.cookSubstitute('swap-used-up')),
    ).toBeNull();
    const missing = t('cookSheet.notInPantry', { amount: '300 g' });
    expect(row('rice').getByText(missing)).toBeVisible();

    await press(recipesTestIDs.cookSubstitute('swap-1'));
    expect(
      row('rice').getByText(
        t('cookSheet.takesInstead', { swap: '200 g quinoa' }),
      ),
    ).toBeVisible();

    await press(recipesTestIDs.cookSubstitute('swap-1'));
    expect(row('rice').getByText(missing)).toBeVisible();
  });

  describe('an amount the server estimates', () => {
    /** Two cups of tahini, about `value` of the bag that holds it. */
    const estimating = (value: number) =>
      new EdgeServer()
        .answers(RecipeIngredientMatchesDocument, {
          recipeIngredientMatches: [
            {
              ingredient: { id: 'tahini', item: null },
              suggestedQuantity: { value: 2, unitId: unitIdOf('cup') },
              stock: {
                state: RecipeIngredientStockState.Uncertain,
                stacks: [
                  {
                    pantryItem: { id: 'pi-tahini' },
                    heldQuantity: null,
                    estimatedUse: { value, unitId: unitIdOf('bag') },
                    isChosen: false,
                  },
                ],
              },
            },
          ],
        })
        .answers(MarkRecipeAsCookedDocument, { markRecipeAsCooked: null });
    const WEIGHED = {
      packageSize: { value: 500, unit: 'g' },
      remaining: { value: 500, unit: 'g' },
    };
    const openTahini = async (
      server: EdgeServer,
      over: Partial<PantryItemSeed> = {},
    ) => {
      await openSheet(
        [line('tahini', 2, 'cup')],
        [stack('tahini', 1, 'bag', over)],
        { who: ME, server },
      );
      await openReady(1, 'tahini');
    };
    const inputSent = (server: EdgeServer) =>
      server.requestsFor(MarkRecipeAsCookedDocument)[0]?.input;

    it.each([
      [
        'by weight in a bag of a known size',
        0.0596,
        WEIGHED,
        t('cookSheet.takesAbout', {
          amount: '2 cups',
          about: 'about 30 g',
          name: 'tahini',
        }),
      ],
      [
        'as a part of one of no known size',
        0.4978,
        {},
        t('cookSheet.takesAbout', {
          amount: '2 cups',
          about: 'about 1/2 bag',
          name: 'tahini',
        }),
      ],
      [
        'in words where it is hardly any',
        0.0265,
        {},
        t('cookSheet.takesLittle', { amount: '2 cups', name: 'tahini' }),
      ],
      [
        'as the rest of the bag where it comes to all of it',
        0.906,
        { quantity: 0.906 },
        t('cookSheet.takesAllLeft', { amount: '7/8 bag', name: 'tahini' }),
      ],
    ])('reads %s', async (_as, value, over, words) => {
      await openTahini(estimating(value), over);

      expect(row('tahini').getByText(words)).toBeVisible();
    });

    it("is taken as shown, and sent beside the recipe's amount", async () => {
      const server = estimating(0.0596);
      await openTahini(server, WEIGHED);

      await press(recipesTestIDs.cookConfirm);

      await isClosed();
      expect(held('tahini')).toHaveTextContent('0.94');
      expect(inputSent(server)).toHaveProperty('ingredientsUsed', [
        {
          recipeIngredientId: 'tahini',
          pantryItemId: 'pi-tahini',
          actualQuantity: { value: 2, unit: { id: unitIdOf('cup') } },
          estimatedQuantity: { value: 0.06, unit: { id: unitIdOf('bag') } },
        },
      ]);
    });

    it('gives way to an amount the person states', async () => {
      const server = estimating(0.0596);
      await openTahini(server, WEIGHED);

      fireEvent.changeText(
        screen.getByTestId(recipesTestIDs.cookLineAmount('tahini')),
        '40',
      );
      expect(row('tahini').getByText(takes('40 g', 'tahini'))).toBeVisible();
      await press(recipesTestIDs.cookConfirm);

      await isClosed();
      expect(inputSent(server)).toHaveProperty('ingredientsUsed', [
        {
          recipeIngredientId: 'tahini',
          pantryItemId: 'pi-tahini',
          actualQuantity: { value: 40, unit: { id: unitIdOf('g') } },
        },
      ]);
    });
  });

  describe('an item picked for an ingredient', () => {
    /** A cook that took 300 g of the arborio. */
    const drawn = (choice: IngredientChoiceScope) => ({
      ingredientsUsed: [
        {
          recipeIngredientId: 'rice',
          pantryItemId: 'pi-arborio',
          actualQuantity: { value: 300, unit: { id: unitIdOf('g') } },
          choice,
        },
      ],
    });
    const STACKS = [...TWO_BAGS, stack('arborio', 1000, 'g')];

    const openMatched = async (server: EdgeServer) => {
      server.answers(MarkRecipeAsCookedDocument, { markRecipeAsCooked: null });
      await openSheet([RICE], STACKS, { who: ME, server });
    };
    const inputSent = (server: EdgeServer) =>
      server.requestsFor(MarkRecipeAsCookedDocument)[0]?.input;

    it('serves it from now on where nothing matched', async () => {
      const server = matching([]);
      await openMatched(server);

      await pickItem('arborio');
      expect(row('rice').getByText(takes('300 g', 'arborio'))).toBeVisible();
      expect(
        screen.getByTestId(recipesTestIDs.cookUseNextTime('rice')),
      ).toBeChecked();
      await press(recipesTestIDs.cookConfirm);

      await isClosed();
      expect(inputSent(server)).toMatchObject(
        drawn(IngredientChoiceScope.Household),
      );
    });

    it('is offered to serve it from now on once some of it is taken', async () => {
      const server = matching([]).answers(MarkRecipeAsCookedDocument, {
        markRecipeAsCooked: null,
      });
      await openSheet([RICE], [stack('arborio', 1, 'bag')], {
        who: ME,
        server,
      });
      const nextTime = () =>
        screen.queryByTestId(recipesTestIDs.cookUseNextTime('rice'));

      await pickItem('arborio');
      expect(nextTime()).toBeNull();

      await press(recipesTestIDs.cookShare('rice', 'quarter'));
      expect(nextTime()).toBeChecked();
    });

    it('serves this cook alone once its switch is off', async () => {
      const server = matching([]);
      await openMatched(server);
      await pickItem('arborio');

      fireEvent(
        screen.getByTestId(recipesTestIDs.cookUseNextTime('rice')),
        'valueChange',
        false,
      );
      await press(recipesTestIDs.cookConfirm);

      await isClosed();
      expect(inputSent(server)).toMatchObject(
        drawn(IngredientChoiceScope.ThisCook),
      );
    });

    it('takes the place of the one chosen at an earlier cook', async () => {
      const server = matching(['basmati'], true);
      await openMatched(server);
      await openReady(1, 'rice');
      expect(row('rice').getByText(t('cookSheet.chosenBefore'))).toBeVisible();

      await pickItem('arborio');
      expect(row('rice').queryByText(t('cookSheet.chosenBefore'))).toBeNull();
      await press(recipesTestIDs.cookConfirm);

      await isClosed();
      expect(inputSent(server)).toMatchObject(
        drawn(IngredientChoiceScope.Household),
      );
      expect(inputSent(server)).not.toHaveProperty(
        'droppedChoiceIngredientIds',
      );
    });

    it('is forgotten once the pantry is said to have none', async () => {
      const server = matching(['basmati'], true);
      await openMatched(server);
      await openReady(1, 'rice');

      await press(recipesTestIDs.cookChooseItem('rice'));
      await userEvent
        .setup()
        .press(
          within(
            await screen.findByTestId(recipesTestIDs.cookItemNone),
          ).getByRole('button'),
        );
      expect(row('rice').getByText(t('cookSheet.takesNothing'))).toBeVisible();
      await press(recipesTestIDs.cookConfirm);

      await isClosed();
      expect(inputSent(server)).toMatchObject({
        ingredientsUsed: [],
        droppedChoiceIngredientIds: ['rice'],
      });
    });
  });
});
