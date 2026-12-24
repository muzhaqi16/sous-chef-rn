// A person with no account, from the welcome screen on, over a server that
// answers nothing: whatever the app sends it is what it must not have asked.

import React from 'react';
import { Linking } from 'react-native';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { prepareRowsOnceOpen } from '#bootstrap/deviceProfileRows';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { Button } from '#components/molecules/Button';
import { Text } from '#components/atoms/Text';
import { useAddShoppingItem } from '#features/shoppingList/hooks/mutations/useAddShoppingItem';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { usePendingMutationCount } from '#hooks/offline/usePendingMutationCount';
import { pressAdd } from '#/test-utils/builders/homeTabs';
import { kitTestIDs } from '#components/testIDs';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import { todayTestIDs } from '#features/today/testIDs';
import { t, translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import App from '../../App';

const tOnboarding = translateIn('onboarding');
const tShoppingList = translateIn('shoppingList');
const tRecipes = translateIn('recipes');
const tMealPlan = translateIn('mealPlan');

/** Presses a button of the last alert raised. */
async function answerAlert(text: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  await act(async () => {
    buttons?.find(button => button.text === text)?.onPress?.();
  });
}

let server: EdgeServer;
let stopPreparing: () => void;

beforeEach(() => {
  jest.clearAllMocks();
  server = new EdgeServer();
  stopPreparing = prepareRowsOnceOpen();
  useStore.setState({
    isHydrated: true,
    user: null,
    deviceProfile: null,
    navigationState: 'loading',
  });
});

afterEach(() => stopPreparing());

/** The app as a fresh install opens it, on the welcome screen. */
async function install() {
  const handedOver = Promise.resolve(null);
  jest.mocked(Linking.getInitialURL).mockReturnValue(handedOver);
  const view = renderOnDevice(<App />, {
    ownNavigation: true,
    realLinks: true,
    link: server.link,
    buildFlags: { useWithoutAccount: true },
  });
  await act(() => handedOver);
  return view;
}

/** From the welcome screen through onboarding, to Today. */
async function setUp() {
  const user = userEvent.setup();
  await user.press(screen.getByText(t('withoutAccount.continue')));
  await answerAlert(t('labels.continue'));
  await user.press(
    await screen.findByTestId(onboardingTestIDs.householdChoice('two')),
  );
  await user.press(screen.getByText(t('labels.continue')));
  await user.press(
    await screen.findByText(tOnboarding('onBoarding.dietaryNothingToAvoid')),
  );
  await screen.findByTestId(onboardingTestIDs.completeScreen);
  await user.press(screen.getByText(t('labels.getStarted')));
}

/** The person, at the tabs. */
const openTab = (name: string) =>
  userEvent.setup().press(screen.getByTestId(kitTestIDs.tab(name)));

/** Adds an item to the list by hand. */
async function addToList(name: string) {
  const user = userEvent.setup();
  await openTab('ShoppingList');
  await pressAdd();
  await user.press(screen.getByTestId(kitTestIDs.tabBarAddAction('manual')));
  await user.type(
    await screen.findByTestId(shoppingListTestIDs.addSheetNameInput),
    name,
  );
  await user.press(
    screen.getByTestId(shoppingListTestIDs.addSheetSubmitButton),
  );
}

/** Adds an item to the list by hand, and ticks it off. */
async function buy(name: string) {
  await addToList(name);
  await userEvent.setup().press(screen.getByRole('checkbox', { name }));
}

/** Puts all that was bought in the pantry. */
async function putAway() {
  const user = userEvent.setup();
  await user.press(purchasedTab());
  await user.press(
    screen.getByTestId(shoppingListTestIDs.batchMoveToPantryButton),
  );
  await answerAlert(tShoppingList('shoppingListTabs.moveAll'));
}

const purchasedTab = () =>
  screen.getByTestId(
    kitTestIDs.filterTab(shoppingListTestIDs.tabBarPrefix, 'purchased'),
  );

async function writeRecipe(name: string) {
  const user = userEvent.setup();
  const press = (button: string) =>
    user.press(screen.getByRole('button', { name: button }));
  const type = (placeholder: string, text: string) =>
    user.type(screen.getByPlaceholderText(placeholder), text);
  await openTab('Recipe');
  await pressAdd();
  await type(tRecipes('recipes.namePlaceholder'), name);
  await press(tRecipes('recipes.addIngredient'));
  await type(tRecipes('recipes.ingredientNamePlaceholder'), 'Rice');
  await user.press(screen.getByTestId(recipesTestIDs.ingredientEditorSave));
  await press(tRecipes('recipes.addStep'));
  await type(tRecipes('recipes.stepInstructionPlaceholder'), 'Simmer');
  await user.press(screen.getByTestId(recipesTestIDs.stepEditorSave));
  await press(t('labels.save'));
}

/** Makes this week's plan, with `recipe` in it today. */
async function plan(recipe: string) {
  const user = userEvent.setup();
  const press = (button: string) =>
    user.press(screen.getByRole('button', { name: button }));
  await openTab('MealPlan');
  await press(tMealPlan('mealPlanEmpty.createFirst'));
  await user.type(screen.getByTestId(mealPlanTestIDs.createNameInput), 'Mine');
  await press(t('labels.save'));
  await pressAdd();
  await press(t('a11y.quickAdd', { name: recipe }));
}

/** The screen `testID` names has `text` on it. */
async function shows(testID: string, text: string) {
  const shown = await screen.findByTestId(testID);
  expect(within(shown).getByText(text)).toBeVisible();
}

/** More changes than the 500 the queue of unsent changes holds. */
const CHANGES = 600;

/** A list's lines to buy and the changes waiting, with a way to add many. */
function ManyLines() {
  const { state } = usePaginatedShoppingItems({ listId: 'list-1' });
  const { addItem } = useAddShoppingItem({ listId: 'list-1' });
  const waiting = usePendingMutationCount();
  const addAll = async () => {
    for (let n = 1; n <= CHANGES; n += 1) {
      await addItem({ itemName: `Item ${n}` });
    }
  };
  return (
    <>
      <Text>{`${state.unpurchased.items.length} to buy`}</Text>
      <Text>{`${waiting} waiting`}</Text>
      <Button title="Add them" onPress={addAll} />
    </>
  );
}

describe('using the app without an account', () => {
  it('sets up a home, a pantry and a list, and lands on Today', async () => {
    await install();

    await setUp();

    await shows(
      todayTestIDs.screen,
      tOnboarding('onBoarding.defaultHomeNameNoName'),
    );
    await shows(todayTestIDs.screen, t('onBoarding.defaultShoppingListName'));
    await openTab('Pantry');
    await shows(pantryTestIDs.screen, t('onBoarding.defaultPantryName'));
    expect(server.received).toEqual([]);
  });

  it('keeps a list, a pantry, a recipe and a plan through a relaunch', async () => {
    const view = await install();
    await setUp();

    await buy('Milk');
    await putAway();
    await addToList('Bread');
    await writeRecipe('Rice pudding');
    await plan('Rice pudding');
    await view.relaunch();

    await shows(todayTestIDs.screen, 'Rice pudding');
    await openTab('ShoppingList');
    await shows(shoppingListTestIDs.screen, 'Bread');
    await userEvent.setup().press(purchasedTab());
    expect(
      within(screen.getByTestId(shoppingListTestIDs.screen)).queryByText(
        'Milk',
      ),
    ).not.toBeOnTheScreen();
    await openTab('Pantry');
    await shows(pantryTestIDs.screen, 'Milk');
    await openTab('MealPlan');
    await shows(mealPlanTestIDs.screen, 'Rice pudding');
    await openTab('Recipe');
    await userEvent
      .setup()
      .press(
        within(screen.getByTestId(kitTestIDs.stateNeedsAccount)).getByText(
          tRecipes('recipes.myRecipes'),
        ),
      );
    expect(await screen.findByText('Rice pudding')).toBeVisible();
    expect(server.received).toEqual([]);
  });

  it('keeps more changes than the unsent limit through a relaunch, none waiting', async () => {
    const view = renderOnDevice(<ManyLines />, {
      seed: [aDeviceProfile(), aShoppingList({ id: 'list-1' })],
      realLinks: true,
      link: server.link,
      buildFlags: { useWithoutAccount: true },
    });
    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: 'Add them' }));
    expect(await screen.findByText(`${CHANGES} to buy`)).toBeVisible();

    await view.relaunch();

    expect(await screen.findByText(`${CHANGES} to buy`)).toBeVisible();
    expect(screen.getByText('0 waiting')).toBeVisible();
    expect(server.received).toEqual([]);
  });
});
