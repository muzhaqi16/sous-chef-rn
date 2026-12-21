import React from 'react';
import { screen } from '@testing-library/react-native';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { aMealPlan, type MealPlanSeed } from '#/test-utils/builders/mealPlan';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import type { Money } from '#domain/money';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import type { MealPlanPermissions } from '#features/mealPlan/domain/mealPlanPermissions';
import { useStore } from '#store';
import { MealPlanSettingsSheet } from '../MealPlanSettingsSheet';

const dollars = (amount: number): Money => ({ amount, currencyCode: 'USD' });

/** What the server computes over the plan, as the screen hands it down. */
const figuresWith = (
  overrides?: Partial<MealPlanFigures>,
): MealPlanFigures => ({
  nutritionSummary: null,
  nutritionGoalProgress: null,
  actualCost: null,
  generatedListIds: [],
  drewFromPantry: () => false,
  state: 'ready',
  refetch: async () => null,
  ...overrides,
});

const EVERY_RIGHT: MealPlanPermissions = {
  canDelete: true,
  canEdit: true,
  canDuplicate: true,
  canGenerateShoppingList: true,
  canSaveAsTemplate: true,
};

/** The cost line for a budget and a recorded spend, in dollars. */
const COST_LINES: ReadonlyArray<
  [string, number | null, number | null, string | null]
> = [
  ['spend against the budget', 50, 30, 'Spent $30.00 of $50.00'],
  ['the budget alone with no spend recorded', 50, null, 'Budget $50.00'],
  [
    'a recorded spend of zero against the budget',
    50,
    0,
    'Spent $0.00 of $50.00',
  ],
  ['the spend alone with no budget', null, 30, 'Spent $30.00'],
  ['no cost with no budget or spend', null, null, null],
  ['no cost with no budget and a spend of zero', null, 0, null],
];

const plan = (seed?: Partial<MealPlanSeed>) =>
  aMealPlan({
    id: 'mp-1',
    name: 'Weekly Plan',
    startsOn: '2024-03-01',
    endsOn: '2024-03-07',
    ...seed,
  });

const homeWithJane = aHome({
  id: 'home-1',
  name: 'My Home',
  members: [{ userId: 'user-2', name: 'Jane Roe' }],
});

const renderSheet = (
  {
    figures = figuresWith(),
    permissions = EVERY_RIGHT,
    deleting = false,
  }: {
    figures?: MealPlanFigures;
    permissions?: MealPlanPermissions;
    deleting?: boolean;
  },
  ...seed: Seed[]
) =>
  renderOnDevice(
    <MealPlanSettingsSheet
      visible
      mealPlanId="mp-1"
      figures={figures}
      permissions={permissions}
      onClose={() => {}}
      onDuplicate={() => {}}
      onSaveAsTemplate={() => {}}
      onDelete={() => {}}
      deleting={deleting}
    />,
    { seed },
  );

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'a@b.c',
      displayName: 'John Doe',
      isEmailVerified: true,
      isOnboarded: true,
    },
  });
});

afterEach(() => {
  useStore.setState({ user: null });
});

describe('MealPlanSettingsSheet', () => {
  it('shows the plan: its name, description, days and the viewer who made it', () => {
    renderSheet({}, plan({ description: 'My meal plan description' }));

    expect(screen.getByText('Plan Settings')).toBeTruthy();
    expect(screen.getByText('Weekly Plan')).toBeTruthy();
    expect(screen.getByText('My meal plan description')).toBeTruthy();
    expect(screen.getByText('Mar 1 - Mar 7, 2024')).toBeTruthy();
    expect(screen.getByText('Created by John Doe')).toBeTruthy();
    expect(screen.queryByText('Generated Lists')).toBeNull();
  });

  it('shows nothing for a plan the device does not hold', () => {
    renderSheet({}, plan({ id: 'mp-2' }));

    expect(screen.queryByText('Plan Settings')).toBeNull();
  });

  it("names a home plan's home, and its maker from the home's members", () => {
    renderSheet(
      {},
      homeWithJane,
      plan({ homeId: 'home-1', creatorId: 'user-2' }),
    );

    expect(screen.getByText('Shared with My Home')).toBeTruthy();
    expect(screen.getByText('Created by Jane Roe')).toBeTruthy();
  });

  // No recorded spend is unknown, not a spend of zero.
  it.each(COST_LINES)('shows %s', (_case, budget, spent, line) => {
    renderSheet(
      {
        figures: figuresWith({
          actualCost: spent === null ? null : dollars(spent),
        }),
      },
      plan({
        budget:
          budget === null ? null : { amount: budget, currencyCode: 'USD' },
      }),
    );

    expect(screen.getByText('Weekly Plan')).toBeTruthy();
    expect(screen.queryAllByText(/Spent|Budget/)).toHaveLength(line ? 1 : 0);
    if (line) expect(screen.getByText(line)).toBeTruthy();
  });

  it("offers what the person may do with it, but not the header's shopping list", () => {
    renderSheet({}, plan());

    expect(screen.getByText('Save as Template')).toBeTruthy();
    expect(screen.getByText('Duplicate Plan')).toBeTruthy();
    expect(screen.getByText('View Nutrition')).toBeTruthy();
    expect(screen.getByText('Delete Plan')).toBeTruthy();
    expect(screen.queryByText('Generate Shopping List')).toBeNull();
  });

  it('offers no template save or delete without those rights', () => {
    renderSheet(
      {
        permissions: {
          ...EVERY_RIGHT,
          canSaveAsTemplate: false,
          canDelete: false,
        },
      },
      plan(),
    );

    expect(screen.getByText('Duplicate Plan')).toBeTruthy();
    expect(screen.queryByText('Save as Template')).toBeNull();
    expect(screen.queryByText('Delete Plan')).toBeNull();
  });

  // The server works out a plan's nutrition.
  it('offers no nutrition without an account', () => {
    renderSheet({}, aDeviceProfile(), plan());

    expect(screen.getByText('Duplicate Plan')).toBeTruthy();
    expect(screen.queryByText('View Nutrition')).toBeNull();
    expect(screen.queryByText('Track nutrition goals')).toBeNull();
  });

  it('says it is deleting while the plan goes', () => {
    renderSheet({ deleting: true }, plan());

    expect(screen.getByText('Deleting...')).toBeTruthy();
  });

  it('lists the lists the plan generated, named from their rows', () => {
    renderSheet(
      { figures: figuresWith({ generatedListIds: ['sl-1', 'sl-2'] }) },
      plan(),
      aShoppingList({ id: 'sl-1', name: 'Grocery Run 1' }),
      aShoppingList({ id: 'sl-2', name: 'Grocery Run 2' }),
    );

    expect(screen.getByText('Generated Lists')).toBeTruthy();
    expect(screen.getByText('Grocery Run 1')).toBeTruthy();
    expect(screen.getByText('Grocery Run 2')).toBeTruthy();
  });
});
