import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { MembershipRole } from '#graphql/generated/schemaTypes';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { aMealPlan, type MealPlanSeed } from '#/test-utils/builders/mealPlan';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import type { Money } from '#domain/money';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import {
  useMealPlanPermissions,
  type ViewerMealPlanPermissions,
} from '#features/mealPlan/hooks/useMealPlanPermissions';
import { useHeldMealPlan } from '#entities/mealPlan/mealPlanData';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { MealPlanSettingsSheet } from '../MealPlanSettingsSheet';

const t = translateIn('mealPlan');

const dollars = (amount: number): Money => ({ amount, currencyCode: 'USD' });

/** What the server computes over the plan, as the screen hands it down. */
const figuresWith = (
  overrides?: Partial<MealPlanFigures>,
): MealPlanFigures => ({
  nutritionSummary: null,
  goals: null,
  goalProgress: null,
  actualCost: null,
  generatedListIds: [],
  drewFromPantry: () => false,
  servingNutrition: () => null,
  state: 'ready',
  refetch: async () => null,
  ...overrides,
});

const EVERY_RIGHT: ViewerMealPlanPermissions = {
  known: true,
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
    permissions?: ViewerMealPlanPermissions;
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
      onSetGoals={() => {}}
      onDuplicate={() => {}}
      onSaveAsTemplate={() => {}}
      onDelete={() => {}}
      deleting={deleting}
    />,
    { seed },
  );

/** The sheet over someone else's plan in `home-1`, on the rights its screen reads. */
function SharedPlanSettings({ spies }: { spies: Record<Gated, jest.Mock> }) {
  const permissions = useMealPlanPermissions(useHeldMealPlan('mp-1').plan);
  return (
    <MealPlanSettingsSheet
      visible
      mealPlanId="mp-1"
      figures={figuresWith()}
      permissions={permissions}
      onClose={() => {}}
      onSaveAsTemplate={spies.template}
      onSetGoals={() => {}}
      onDuplicate={spies.duplicate}
      onDelete={spies.delete}
      deleting={false}
    />
  );
}

type Gated = 'template' | 'duplicate' | 'delete';
const CONNECT = t('errors.codes.needsConnection');

const GATED: Record<Gated, string> = {
  template: t('labels.saveAsTemplate'),
  duplicate: t('labels.duplicatePlan'),
  delete: t('mealPlanSettings.deletePlanLabel'),
};

const NEEDS_EDIT = t('mealPlanSettings.editNeedsRole');
const NEEDS_DELETE = t('mealPlanSettings.deleteNeedsRole');
const LOADING = t('labels.loading');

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
  useStore.setState({ user: null, isOnline: true });
});

describe('MealPlanSettingsSheet', () => {
  it('shows the plan: its name, description, days and the viewer who made it', () => {
    renderSheet({}, plan({ description: 'My meal plan description' }));

    expect(screen.getByText('Plan settings')).toBeTruthy();
    expect(screen.getByText('Weekly Plan')).toBeTruthy();
    expect(screen.getByText('My meal plan description')).toBeTruthy();
    expect(screen.getByText('Mar 1 - Mar 7, 2024')).toBeTruthy();
    expect(screen.getByText('Created by John Doe')).toBeTruthy();
    expect(screen.queryByText('Generated lists')).toBeNull();
  });

  it('shows nothing for a plan the device does not hold', () => {
    renderSheet({}, plan({ id: 'mp-2' }));

    expect(screen.queryByText('Plan settings')).toBeNull();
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

    expect(screen.getByText('Save as template')).toBeTruthy();
    expect(screen.getByText('Duplicate plan')).toBeTruthy();
    expect(screen.getByText('View nutrition')).toBeTruthy();
    expect(screen.getByText('Delete plan')).toBeTruthy();
    expect(screen.queryByText('Generate shopping list')).toBeNull();
  });

  it.each([
    [
      'a member, who may not delete it',
      [aHome({ id: 'home-1', role: MembershipRole.Member })],
      { template: null, duplicate: null, delete: NEEDS_DELETE },
    ],
    [
      'a guest, who may only view it',
      [aHome({ id: 'home-1', role: MembershipRole.Guest })],
      { template: NEEDS_EDIT, duplicate: NEEDS_EDIT, delete: NEEDS_DELETE },
    ],
    [
      'someone whose role is not held yet, as loading',
      [],
      { template: LOADING, duplicate: LOADING, delete: LOADING },
    ],
    [
      'someone whose role is not held and cannot be read offline',
      [],
      { template: CONNECT, duplicate: CONNECT, delete: CONNECT },
      false,
    ],
  ])(
    'lists what it cannot run, disabled and why, for %s',
    (_, home, reasons, isOnline = true) => {
      useStore.setState({ isOnline });
      const spies = {
        template: jest.fn(),
        duplicate: jest.fn(),
        delete: jest.fn(),
      };
      renderOnDevice(<SharedPlanSettings spies={spies} />, {
        seed: [
          anAccount({ id: 'user-1', dietaryProfile: { id: 'diet-1' } }),
          ...home,
          plan({ homeId: 'home-1', ownerId: 'user-2' }),
        ],
      });

      for (const key of ['template', 'duplicate', 'delete'] as const) {
        const reason = reasons[key];
        const action = screen.getByRole('button', {
          name: new RegExp(`^${GATED[key]}`),
        });
        if (reason === null) {
          expect(action).toBeEnabled();
          continue;
        }
        expect(action).toBeDisabled();
        expect(action).toHaveProp(
          'accessibilityLabel',
          `${GATED[key]}, ${reason}`,
        );
        expect(screen.getAllByText(reason).length).toBeGreaterThan(0);
        fireEvent.press(action);
        expect(spies[key]).not.toHaveBeenCalled();
      }
      const goals = screen.getByRole('button', {
        name: new RegExp(`^${t('labels.trackNutritionGoals')}`),
      });
      if (reasons.template === null) expect(goals).toBeEnabled();
      else expect(goals).toBeDisabled();
      if (home.length === 0) {
        expect(screen.queryByText(NEEDS_EDIT)).toBeNull();
        expect(screen.queryByText(NEEDS_DELETE)).toBeNull();
      }
    },
  );

  it.each([
    ['still being read', 'loading', true, LOADING],
    ['out of reach offline', 'offline', false, CONNECT],
    ['refused', 'error', true, t('dataState.errorTitle')],
  ] as const)(
    'lists nutrition disabled, and why, while it is %s',
    (_, state, isOnline, reason) => {
      useStore.setState({ isOnline });
      renderSheet({ figures: figuresWith({ state }) }, plan());

      expect(
        screen.getByRole('button', {
          name: `${t('mealPlanSettings.viewNutrition')}, ${reason}`,
        }),
      ).toBeDisabled();
    },
  );

  // The server works out a plan's nutrition.
  it('offers no nutrition without an account', () => {
    renderSheet({}, aDeviceProfile(), plan());

    expect(screen.getByText('Duplicate plan')).toBeTruthy();
    expect(screen.queryByText('View nutrition')).toBeNull();
    expect(screen.queryByText('Track nutrition goals')).toBeNull();
  });

  it('says it is deleting while the plan goes', () => {
    renderSheet({ deleting: true }, plan());

    expect(screen.getByRole('button', { name: GATED.delete })).toBeBusy();
  });

  it('lists the lists the plan generated, named from their rows', () => {
    renderSheet(
      { figures: figuresWith({ generatedListIds: ['sl-1', 'sl-2'] }) },
      plan(),
      aShoppingList({ id: 'sl-1', name: 'Grocery Run 1' }),
      aShoppingList({ id: 'sl-2', name: 'Grocery Run 2' }),
    );

    expect(screen.getByText('Generated lists')).toBeTruthy();
    expect(screen.getByText('Grocery Run 1')).toBeTruthy();
    expect(screen.getByText('Grocery Run 2')).toBeTruthy();
  });
});
