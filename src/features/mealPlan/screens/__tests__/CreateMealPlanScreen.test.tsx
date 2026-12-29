import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { addDays, addMonths, format, startOfMonth } from 'date-fns';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { aMealTemplate } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toDateKey } from '#domain/dateKey';
import { isRecord } from '#utils/isRecord';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import { CreateMealPlanDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { CreateMealPlanScreen } from '../CreateMealPlanScreen';

const t = translateIn('mealPlan');

/** The tabs the form was opened from, beneath it. */
const tabs = () =>
  screen.getByText(standInText('Home'), { includeHiddenElements: true });

const ME = 'user-1';
const HOME = aHome({ id: 'h1', name: 'Our place' });

/** The account's row, with the dietary profile the person cooks from. */
const account = (cooksFor: number | null, profile: boolean): Seed =>
  anAccount({
    id: ME,
    dietaryProfile: profile ? { id: 'profile-1', cooksFor } : null,
  });

/** The id the device minted for what it sent, as the server reads it. */
const mintedIdOf = ({ input }: { input?: unknown }) =>
  isRecord(input) && typeof input.id === 'string' ? input.id : '';

/** A server that makes each plan it is sent. */
const creating = () =>
  new EdgeServer().answersFrom(CreateMealPlanDocument, variables => ({
    createMealPlan: {
      __typename: 'CreateMealPlanPayload',
      mealPlan: { id: mintedIdOf(variables) },
    },
  }));

function openCreate({
  homes = [HOME],
  templates = [],
  cooksFor = 4,
  profile = true,
  profileHeld = false,
  server = creating(),
}: {
  homes?: readonly Seed[];
  /** The templates the device holds. */
  templates?: readonly Seed[];
  cooksFor?: number | null;
  /** Whether the person has a dietary profile. */
  profile?: boolean;
  /** Whether the account's row lands only when the test says. */
  profileHeld?: boolean;
  server?: EdgeServer;
} = {}) {
  const held = account(cooksFor, profile);
  renderOnDevice(<CreateMealPlanScreen />, {
    seed: [...homes, ...templates, ...(profileHeld ? [] : [held])],
    link: server.link,
    from: { name: 'Home' },
  });
  return {
    server,
    accountLands: () => {
      act(() => {
        seedDevice(held);
      });
    },
  };
}

/** The first of next month: after today, a page on in the picker, whatever the day. */
const START = startOfMonth(addMonths(new Date(), 1));

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    screen.getByTestId(mealPlanTestIDs.createNameInput),
    '  Week one ',
  );
  // The start date's field: the form's only expandable button.
  await user.press(screen.getByRole('button', { expanded: false, name: /./ }));
  await user.press(screen.getByLabelText(t('a11y.nextMonth')));
  await user.press(
    screen.getByRole('button', { name: format(START, 'EEEE d MMMM yyyy') }),
  );
}

const save = (user: ReturnType<typeof userEvent.setup>) =>
  user.press(screen.getByLabelText(t('labels.save')));

/** Each sheet renders inline in Jest, with its own close; the screen's comes first. */
const close = (user: ReturnType<typeof userEvent.setup>) =>
  user.press(screen.getAllByTestId(kitTestIDs.headerCloseButton)[0]!);

/** The input of the plan the form sent. */
const sentPlan = (server: EdgeServer): Record<string, unknown> => {
  const [first] = server.requestsFor(CreateMealPlanDocument);
  const input = first?.input;
  if (!isRecord(input)) throw new Error('no plan was sent');
  return input;
};

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: ME,
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    selectedHomeId: 'h1',
    isOnline: true,
    apiReachable: true,
  });
});

describe('a new meal plan', () => {
  it('sends a week from the picked day, for its home and who the person cooks for, then leaves', async () => {
    const { server } = openCreate();
    const user = userEvent.setup();
    await fill(user);

    await save(user);
    await server.answered(CreateMealPlanDocument);
    await act(async () => undefined);

    const sent = sentPlan(server);
    expect(sent).toMatchObject({
      name: 'Week one',
      startsOn: toDateKey(START),
      endsOn: toDateKey(addDays(START, 6)),
      servings: 4,
      homeId: 'h1',
    });
    expect(sent.description).toBeUndefined();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(tabs()).toBeVisible();
  });

  it('asks before leaving what was typed', async () => {
    openCreate();
    const user = userEvent.setup();
    await fill(user);

    await close(user);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('confirmations.discardChangesTitle'),
      t('confirmations.discardChanges'),
      expect.anything(),
    );
    expect(tabs()).not.toBeVisible();
  });

  it('runs a month to the day before the same day next month', async () => {
    const { server } = openCreate();
    const user = userEvent.setup();
    await fill(user);
    // The form's own, ahead of the template sheets'.
    const [monthly] = screen.getAllByText(t('mealPlan.monthly'));
    if (!monthly) throw new Error('no monthly plan type');
    await user.press(monthly);

    await save(user);
    await server.requested(CreateMealPlanDocument);

    expect(sentPlan(server)).toMatchObject({
      endsOn: toDateKey(addDays(addMonths(START, 1), -1)),
    });
  });

  it('says on its field what the API would refuse, then sends the plan put right', async () => {
    const { server } = openCreate();
    const user = userEvent.setup();
    await fill(user);
    const budget = screen.getByTestId(mealPlanTestIDs.createBudgetInput);
    const description = screen.getByTestId(
      mealPlanTestIDs.createDescriptionInput,
    );
    fireEvent.changeText(budget, 'abc');
    fireEvent.changeText(description, 'd'.repeat(2001));

    await save(user);

    expect(screen.getByText(t('errors.invalidBudget'))).toBeOnTheScreen();
    expect(
      screen.getByText(t('errors.textTooLong', { max: 2000 })),
    ).toBeOnTheScreen();
    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([]);

    fireEvent.changeText(budget, '12,50');
    fireEvent.changeText(description, 'Quick dinners');
    await save(user);
    await server.requested(CreateMealPlanDocument);

    expect(sentPlan(server)).toMatchObject({
      description: 'Quick dinners',
      budgetAmount: { amount: '12.5' },
    });
  });

  it('tracks nutrition only on request, and only with a profile', async () => {
    const { server } = openCreate();
    const user = userEvent.setup();
    await fill(user);
    await user.press(screen.getByText(t('labels.trackNutritionGoals')));

    await save(user);
    await server.requested(CreateMealPlanDocument);

    expect(sentPlan(server)).toMatchObject({ dietaryProfileId: 'profile-1' });
  });

  it('offers no nutrition tracking without a profile', async () => {
    openCreate({ profile: false });

    expect(
      screen.queryByText(t('labels.trackNutritionGoals')),
    ).not.toBeOnTheScreen();
  });

  it('offers no nutrition tracking without an account', async () => {
    openCreate();
    expect(screen.getByText(t('labels.trackNutritionGoals'))).toBeVisible();

    act(() => seedDevice(aDeviceProfile({ id: ME })));

    expect(
      screen.queryByText(t('labels.trackNutritionGoals')),
    ).not.toBeOnTheScreen();
  });

  it('offers sharing with a home only when there is one', async () => {
    openCreate({ homes: [] });

    expect(screen.queryByText(t('mealPlan.shareWith'))).not.toBeOnTheScreen();
  });

  it('offers sharing with the home there is', async () => {
    openCreate();

    expect(screen.getByText(t('mealPlan.shareWith'))).toBeTruthy();
  });
});

describe('its servings', () => {
  it('fill from who the person cooks for when that answers late', async () => {
    const { accountLands } = openCreate({ profileHeld: true, cooksFor: 5 });
    expect(screen.getByDisplayValue('2')).toBeTruthy();

    accountLands();

    expect(screen.getByDisplayValue('5')).toBeTruthy();
  });

  it('keep the count the person chose over a late answer', async () => {
    const { accountLands } = openCreate({ profileHeld: true, cooksFor: 5 });
    const user = userEvent.setup();
    const field = screen.getByDisplayValue('2');
    await user.clear(field);
    await user.type(field, '3');

    accountLands();

    expect(screen.getByDisplayValue('3')).toBeTruthy();
  });
});

describe('a refused plan', () => {
  it('says why on the field it names', async () => {
    const { server } = openCreate({
      server: new EdgeServer().answers(CreateMealPlanDocument, {
        createMealPlan: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          disposition: ErrorDisposition.Fail,
          message: 'Too long',
          issues: [{ path: 'input.name' }],
        },
      }),
    });
    const user = userEvent.setup();
    await fill(user);

    await save(user);
    await server.answered(CreateMealPlanDocument);
    await act(async () => undefined);

    expect(
      screen.getByTestId(mealPlanTestIDs.createNameInput).props
        .accessibilityLabel,
    ).toContain(t('a11y.fieldError', { error: t('mealPlan.failedToCreate') }));
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(tabs()).not.toBeVisible();
  });

  it('says why in an alert when it names no field, as for dates a personal plan has', async () => {
    const { server } = openCreate({
      server: new EdgeServer().answers(CreateMealPlanDocument, {
        createMealPlan: {
          __typename: 'ConflictError',
          code: ErrorCode.Conflict,
          disposition: ErrorDisposition.Fail,
          message: 'Overlaps',
        },
      }),
    });
    const user = userEvent.setup();
    await fill(user);

    await save(user);
    await server.answered(CreateMealPlanDocument);
    await act(async () => undefined);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('mealPlan.overlaps'),
    );
    expect(tabs()).not.toBeVisible();
  });
});

describe('a template', () => {
  it('opens its preview in place of the browser once picked', async () => {
    openCreate({ templates: [aMealTemplate({ id: 'template-1' })] });
    const user = userEvent.setup();

    await user.press(screen.getByText(t('mealPlan.orCreateFromTemplate')));
    await user.press(screen.getByText('Weeknights'));

    expect(screen.getByText(t('templatePreview.configuration'))).toBeVisible();
    expect(
      screen.queryByText(t('templateBrowser.title')),
    ).not.toBeOnTheScreen();
  });
});
