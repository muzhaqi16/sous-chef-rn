'use no memo';
import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { addDays } from 'date-fns';
import { anAccount } from '#/test-utils/builders/account';
import { aMealPlan, noMealPlans } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { CreateMealPlanItemDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { t } from '#i18n';
import { toDateKey } from '#utils/dateUtils';
import { isRecord } from '#utils/isRecord';
import { AddToMealPlanSheet } from '../AddToMealPlanSheet';

const TODAY = new Date();

/** `plan-1`, the week from today: the sheet opens on today. */
const thisWeek = aMealPlan({
  id: 'plan-1',
  name: 'Week Plan',
  startDate: toDateKey(TODAY),
  endDate: toDateKey(addDays(TODAY, 6)),
});

/** The server queueing the meal, as the offline queue answers. */
const queueing = () =>
  new EdgeServer().answers(CreateMealPlanItemDocument, {
    createMealPlanItem: null,
  });

const onClose = jest.fn();

const sheetFor = (initialMealType?: MealType) => (
  <AddToMealPlanSheet
    visible
    onClose={onClose}
    recipeId="recipe-1"
    initialMealType={initialMealType}
  />
);

const openSheet = (
  server: EdgeServer,
  plans: Seed,
  initialMealType?: MealType,
) =>
  renderOnDevice(sheetFor(initialMealType), {
    seed: [anAccount({ id: 'user-1' }), plans],
    link: server.link,
  });

const addButton = () => screen.getByRole('button', { name: t('labels.add') });

/** The inputs of every meal the server was sent, oldest first. */
const mealsSent = (server: EdgeServer): Record<string, unknown>[] =>
  server
    .requestsFor(CreateMealPlanItemDocument)
    .map(({ input }) => (isRecord(input) ? input : {}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('AddToMealPlanSheet', () => {
  it('asks for the day and the meal on the plan it adds to', () => {
    openSheet(new EdgeServer(), thisWeek);

    expect(screen.getByText('Add to Meal Plan')).toBeTruthy();
    expect(screen.getByText('Date')).toBeTruthy();
    expect(screen.getByText('Meal Type')).toBeTruthy();
    for (const meal of ['Breakfast', 'Lunch', 'Dinner', 'Snack']) {
      expect(screen.getByText(meal)).toBeTruthy();
    }
  });

  it('adds the recipe on the meal picked, on the day shown, then closes', async () => {
    const server = queueing();
    openSheet(server, thisWeek);

    const user = userEvent.setup();
    await user.press(screen.getByText('Lunch'));
    await user.press(addButton());
    await server.answered(CreateMealPlanItemDocument);

    expect(mealsSent(server)).toEqual([
      {
        id: expect.any(String),
        mealPlanId: 'plan-1',
        meal: { recipeId: 'recipe-1' },
        mealType: 'LUNCH',
        date: toDateKey(TODAY),
      },
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it('opens fresh: the meal picked goes with the closing', async () => {
    const server = queueing();
    const view = openSheet(server, thisWeek, 'SNACK');
    const user = userEvent.setup();
    await user.press(screen.getByText('Lunch'));

    view.rerender(
      <AddToMealPlanSheet
        visible={false}
        onClose={onClose}
        recipeId="recipe-1"
        initialMealType="SNACK"
      />,
    );
    view.rerender(sheetFor('SNACK'));
    await user.press(addButton());
    await server.answered(CreateMealPlanItemDocument);

    expect(mealsSent(server).map(meal => meal.mealType)).toEqual(['SNACK']);
  });

  it('says there is no plan to add to, and adds nothing', () => {
    openSheet(new EdgeServer(), noMealPlans);

    expect(
      screen.getByText('No active meal plan. Create one first.'),
    ).toBeTruthy();
    expect(addButton()).toBeDisabled();
  });
});
