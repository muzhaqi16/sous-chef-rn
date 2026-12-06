import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import {
  landListSeed,
  renderWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { planRow } from '#/test-utils/fixtures/mealPlanFixtures';
import type { MealPlanRow } from '#entities/mealPlan/mealPlanRows.generated';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import { useStore } from '#store';
import { MealPlanSettingsSheet } from '../MealPlanSettingsSheet';
import type { MealPlanPermissions } from '#features/mealPlan/utils/mealPlanPermissions';
import { money } from '#/test-utils/fixtures/money';

type MealPlanSettingsSheetProps = React.ComponentProps<
  typeof MealPlanSettingsSheet
>;

const render = (element: React.ReactElement<MealPlanSettingsSheetProps>) =>
  renderWithApollo(element);

jest.mock('#components/atoms/Icon', () => ({
  Icon: () => null,
}));

jest.mock('../NutritionSummaryCard', () => ({
  NutritionSummaryCard: () => {
    const { View, Text } = require('react-native');
    return (
      <View testID="nutrition-summary-card">
        <Text>Nutrition Summary</Text>
      </View>
    );
  },
}));

holdListsInReplica();

const makeMealPlan = (overrides?: Partial<MealPlanRow>): MealPlanRow =>
  planRow({
    id: 'mp-1',
    name: 'Weekly Plan',
    description: 'My meal plan description',
    startDate: '2024-03-01',
    endDate: '2024-03-07',
    budgetAmount: null,
    homeId: null,
    createdBy: { __typename: 'User', id: 'user-1' },
    user: { __typename: 'User', id: 'user-1' },
    ...overrides,
  });

/** What the server computes over the plan, as the screen hands it down. */
const makeFigures = (
  overrides?: Partial<MealPlanFigures>,
): MealPlanFigures => ({
  nutritionSummary: {
    __typename: 'MealPlanNutritionSummary',
    totalCalories: 0,
    totalProtein: 0,
    totalCarbs: 0,
    totalFat: 0,
    avgDailyCalories: 0,
    avgDailyProtein: 0,
    avgDailyCarbs: 0,
    avgDailyFat: 0,
    totalMeals: 0,
    mealsWithNutrition: 0,
    coveragePercentage: 0,
    mealTypeBreakdown: [],
  },
  nutritionGoalProgress: null,
  actualCost: null,
  generatedListIds: [],
  usedPantryItemsOf: () => [],
  state: 'ready',
  refetch: async () => {},
  ...overrides,
});

const defaultPermissions: MealPlanPermissions = {
  canDelete: true,
  canEdit: true,
  canDuplicate: true,
  canGenerateShoppingList: true,
  canSaveAsTemplate: true,
};

const defaultProps: MealPlanSettingsSheetProps = {
  visible: true,
  mealPlan: makeMealPlan(),
  figures: makeFigures(),
  permissions: defaultPermissions,
  onClose: jest.fn(),
  onDuplicate: jest.fn(),
  onSaveAsTemplate: jest.fn(),
  onDelete: jest.fn(),
  deleting: false,
};

describe('MealPlanSettingsSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useStore.setState({
      user: {
        id: 'user-1',
        email: 'a@b.c',
        displayName: 'John Doe',
        emailVerified: true,
        onBoarded: true,
      },
    });
  });

  afterEach(() => {
    useStore.setState({ user: null });
  });

  it('renders Plan Settings header', () => {
    render(<MealPlanSettingsSheet {...defaultProps} />);
    expect(screen.getByText('Plan Settings')).toBeTruthy();
  });

  it('renders null when mealPlan is null', () => {
    render(<MealPlanSettingsSheet {...defaultProps} mealPlan={null} />);
    expect(screen.queryByText('Plan Settings')).toBeNull();
  });

  it('renders the plan name', () => {
    render(<MealPlanSettingsSheet {...defaultProps} />);
    expect(screen.getByText('Weekly Plan')).toBeTruthy();
  });

  it('renders the plan description', () => {
    render(<MealPlanSettingsSheet {...defaultProps} />);
    expect(screen.getByText('My meal plan description')).toBeTruthy();
  });

  it('renders the date range', () => {
    render(<MealPlanSettingsSheet {...defaultProps} />);
    expect(screen.getByText('Mar 1 - Mar 7, 2024')).toBeTruthy();
  });

  it('renders the home name from its row', () => {
    holdHomes([{ id: 'home-1', name: 'My Home' }]);
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        mealPlan={makeMealPlan({ homeId: 'home-1' })}
      />,
    );
    expect(screen.getByText('Shared with My Home')).toBeTruthy();
  });

  it('names the viewer as the creator of a personal plan', () => {
    render(<MealPlanSettingsSheet {...defaultProps} />);
    expect(screen.getByText('Created by John Doe')).toBeTruthy();
  });

  it("names a home plan's creator from the home's members", () => {
    holdHomes([
      {
        id: 'home-1',
        name: 'My Home',
        members: [{ id: 'm-2', userId: 'user-2', displayName: 'Jane Roe' }],
      },
    ]);
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        mealPlan={makeMealPlan({
          homeId: 'home-1',
          createdBy: { __typename: 'User', id: 'user-2' },
        })}
      />,
    );
    expect(screen.getByText('Created by Jane Roe')).toBeTruthy();
  });

  it('shows spend vs budget when a budget is set', () => {
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        mealPlan={makeMealPlan({ budgetAmount: money(50) })}
        figures={makeFigures({ actualCost: money(30) })}
      />,
    );
    expect(screen.getByText('Spent $30.00 of $50.00')).toBeTruthy();
    expect(screen.queryByText('Budget $50.00')).toBeNull();
  });

  // No recorded spend is unknown, not a spend of zero.
  it('shows the budget alone when no spend is recorded against it', () => {
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        mealPlan={makeMealPlan({ budgetAmount: money(50) })}
        figures={makeFigures({ actualCost: null })}
      />,
    );
    expect(screen.getByText('Budget $50.00')).toBeTruthy();
    expect(screen.queryByText(/Spent/)).toBeNull();
  });

  it('shows a recorded spend of zero against the budget as zero', () => {
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        mealPlan={makeMealPlan({ budgetAmount: money(50) })}
        figures={makeFigures({ actualCost: money(0) })}
      />,
    );
    expect(screen.getByText('Spent $0.00 of $50.00')).toBeTruthy();
  });

  it('shows the spend alone when there is no budget', () => {
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        mealPlan={makeMealPlan({ budgetAmount: null })}
        figures={makeFigures({ actualCost: money(30) })}
      />,
    );
    expect(screen.getByText('Spent $30.00')).toBeTruthy();
    expect(screen.queryByText(/Budget/)).toBeNull();
  });

  it.each([
    ['no spend is recorded', null],
    ['the recorded spend is zero', money(0)],
  ])('shows no cost line without a budget when %s', (_label, actualCost) => {
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        mealPlan={makeMealPlan({ budgetAmount: null })}
        figures={makeFigures({ actualCost: actualCost })}
      />,
    );
    expect(screen.getByText('Weekly Plan')).toBeTruthy();
    expect(screen.queryByText(/Spent/)).toBeNull();
    expect(screen.queryByText(/Budget/)).toBeNull();
  });

  it('renders action items', () => {
    render(<MealPlanSettingsSheet {...defaultProps} />);
    expect(screen.getByText('Save as Template')).toBeTruthy();
    expect(screen.getByText('Duplicate Plan')).toBeTruthy();
    expect(screen.getByText('View Nutrition')).toBeTruthy();
  });

  // The header already offers it; one way in per action.
  it("does not repeat the header's Generate Shopping List", () => {
    render(<MealPlanSettingsSheet {...defaultProps} />);
    expect(screen.queryByText('Generate Shopping List')).toBeNull();
  });

  it('saves the plan as a template from the menu', () => {
    const onSaveAsTemplate = jest.fn();
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        onSaveAsTemplate={onSaveAsTemplate}
      />,
    );
    fireEvent.press(screen.getByText('Save as Template'));
    expect(onSaveAsTemplate).toHaveBeenCalledTimes(1);
  });

  it('offers no template save without the permission', () => {
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        permissions={{ ...defaultPermissions, canSaveAsTemplate: false }}
      />,
    );
    expect(screen.queryByText('Save as Template')).toBeNull();
  });

  it('renders Delete Plan when user has delete permission', () => {
    render(<MealPlanSettingsSheet {...defaultProps} />);
    expect(screen.getByText('Delete Plan')).toBeTruthy();
  });

  it('does not render Delete Plan when user lacks delete permission', () => {
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        permissions={{ ...defaultPermissions, canDelete: false }}
      />,
    );
    expect(screen.queryByText('Delete Plan')).toBeNull();
  });

  it('shows Deleting... text when deleting', () => {
    render(<MealPlanSettingsSheet {...defaultProps} deleting={true} />);
    expect(screen.getByText('Deleting...')).toBeTruthy();
  });

  it('does not show description when not provided', () => {
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        mealPlan={makeMealPlan({ description: null })}
      />,
    );
    expect(screen.queryByText('My meal plan description')).toBeNull();
  });

  it('renders the lists the plan generated, named from their rows', () => {
    landListSeed([
      { __typename: 'ShoppingList', id: 'sl-1', name: 'Grocery Run 1' },
      { __typename: 'ShoppingList', id: 'sl-2', name: 'Grocery Run 2' },
    ]);
    render(
      <MealPlanSettingsSheet
        {...defaultProps}
        figures={makeFigures({ generatedListIds: ['sl-1', 'sl-2'] })}
      />,
    );
    expect(screen.getByText('Generated Lists')).toBeTruthy();
    expect(screen.getByText('Grocery Run 1')).toBeTruthy();
    expect(screen.getByText('Grocery Run 2')).toBeTruthy();
  });

  it('renders no generated-lists section for a plan that generated none', () => {
    render(<MealPlanSettingsSheet {...defaultProps} />);
    expect(screen.getByText('Weekly Plan')).toBeTruthy();
    expect(screen.queryByText('Generated Lists')).toBeNull();
  });
});
