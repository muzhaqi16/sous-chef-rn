import { act, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { UpdateDietaryProfileDocument } from '#operations/user/user.generated';
import { navigationRef } from '#services/NavigationService';
import { useStore } from '#store';
import { kitTestIDs } from '#components/testIDs';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import { lightTheme } from '#theme/themes';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
} from '#features/onboarding/store/onboardingProgressStore';
import { onboardingScreens } from '../registration';

const t = translateIn('onboarding');

/** Offline, each answer is queued: the queue answers with no payload. */
const queueing = () =>
  new EdgeServer().answers(UpdateDietaryProfileDocument, {
    updateDietaryProfile: null,
  });

interface Visit {
  /** Who the person said they cook for before a restart. */
  saved?: number | null;
  home?: Seed | null;
  firstName?: string;
}

async function arrive({
  saved = null,
  home = aHome({ id: 'home-1', name: "Maya's home" }),
  firstName = 'Maya',
}: Visit = {}) {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'maya@example.com',
      isEmailVerified: true,
      isOnboarded: false,
      ...(firstName ? { firstName } : {}),
    },
  });
  const server = queueing();
  renderScreenOnDevice(
    onboardingScreens.Household,
    { name: 'Household' },
    {
      screens: { Dietary: standIn },
      seed: [
        anAccount({ dietaryProfile: { id: 'dp-1', cooksFor: saved } }),
        ...(home ? [home] : []),
      ],
      link: server.link,
    },
  );
  await act(async () => undefined);
  return server;
}

const choose = (user: ReturnType<typeof userEvent.setup>, choice: Choice) =>
  user.press(screen.getByTestId(onboardingTestIDs.householdChoice(choice)));

const pressContinue = (user: ReturnType<typeof userEvent.setup>) =>
  user.press(screen.getByText(t('labels.continue')));

type Choice = 'one' | 'two' | 'family';

/** Whether `choice` is checked, read on the step behind the next one too. */
const checked = (choice: Choice) =>
  screen.getByTestId(onboardingTestIDs.householdChoice(choice), {
    includeHiddenElements: true,
  }).props.accessibilityState?.checked;

/** What the profile was sent, once its answer has landed. */
const sent = async (server: EdgeServer, nth = 1) => {
  await server.answered(UpdateDietaryProfileDocument, nth);
  return server.requestsFor(UpdateDietaryProfileDocument);
};

/** The dietary step, which follows. */
const dietaryStep = () => screen.queryByText('Dietary');

const recordedCooksFor = () => useOnboardingProgressStore.getState().cooksFor;

beforeEach(() => {
  jest.clearAllMocks();
  useOnboardingProgressStore.setState({ ...initialOnboardingProgress });
});

afterEach(() => useStore.setState({ user: null }));

describe('HouseholdStepScreen — the greeting', () => {
  it('greets the user by first name, with the home they can rename', async () => {
    const user = userEvent.setup();
    await arrive();

    expect(screen.getByText('Welcome, Maya')).toBeTruthy();
    expect(screen.getByText(t('onBoarding.householdTitle'))).toBeTruthy();
    await user.press(screen.getByTestId(onboardingTestIDs.householdHomeName));
    expect(screen.getByText(t('onBoarding.renameHomeTitle'))).toBeTruthy();
  });

  it('takes a rename at the platform floor', async () => {
    await arrive();

    expect(screen.getByTestId(onboardingTestIDs.householdHomeName)).toHaveStyle(
      {
        minWidth: lightTheme.sizes.touchTarget.min,
        minHeight: lightTheme.sizes.touchTarget.min,
      },
    );
  });

  it('greets without a name when the account has none', async () => {
    await arrive({
      firstName: '',
      home: aHome({ id: 'home-1', name: 'My home' }),
    });

    expect(screen.getByText(t('onBoarding.greetingNoName'))).toBeTruthy();
    expect(screen.getByText('My home')).toBeTruthy();
  });

  it('names a joined home without offering to rename it', async () => {
    await arrive({
      home: aHome({ id: 'home-1', name: "Sam's home", role: 'MEMBER' }),
    });

    const name = screen.getByTestId(onboardingTestIDs.householdHomeName);
    expect(name).toHaveTextContent("Sam's home");
    expect(name.props.accessibilityRole).not.toBe('button');
  });
});

describe('HouseholdStepScreen — setup still running', () => {
  it('is answered and saved before the home exists', async () => {
    // Setup creates the home beside this question: nothing is selected yet.
    const user = userEvent.setup();
    const server = await arrive({ home: null });

    expect(screen.getByText('Welcome, Maya')).toBeTruthy();
    expect(screen.queryByText("Maya's home")).toBeNull();
    await choose(user, 'two');
    await pressContinue(user);

    expect(await sent(server)).toEqual([{ input: { cooksFor: 2 } }]);
    expect(dietaryStep()).toBeVisible();
  });
});

describe('HouseholdStepScreen — answers already saved', () => {
  it('shows "Two of us" chosen when it was saved before a restart', async () => {
    await arrive({ saved: 2 });

    expect(checked('two')).toBe(true);
    expect(checked('one')).toBe(false);
  });

  it('reopens a saved family with its count', async () => {
    await arrive({ saved: 5 });

    expect(checked('family')).toBe(true);
    expect(
      screen.getByText(t('labels.peopleCount', { count: 5 })),
    ).toBeTruthy();
  });
});

describe('HouseholdStepScreen', () => {
  it('opens with nothing chosen and nothing to continue with', async () => {
    await arrive();

    expect([checked('one'), checked('two'), checked('family')]).toEqual([
      false,
      false,
      false,
    ]);
    expect(screen.queryByText(t('labels.continue'))).toBeNull();
  });

  it('saves the last answer chosen, only on Continue', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await choose(user, 'one');
    expect(checked('one')).toBe(true);
    await choose(user, 'two');
    expect([checked('one'), checked('two')]).toEqual([false, true]);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([]);
    expect(dietaryStep()).toBeNull();

    await pressContinue(user);

    expect(await sent(server)).toEqual([{ input: { cooksFor: 2 } }]);
    expect(dietaryStep()).toBeVisible();
    expect(recordedCooksFor()).toBe(2);
  });

  it('saves a family with the count set for it', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await choose(user, 'family');
    expect(
      screen.getByText(t('labels.peopleCount', { count: 4 })),
    ).toBeTruthy();
    await user.press(screen.getByTestId(kitTestIDs.peopleMore));
    await pressContinue(user);

    expect(await sent(server)).toEqual([{ input: { cooksFor: 5 } }]);
    expect(dietaryStep()).toBeVisible();
  });

  it('counts a family by tapping, never below three', async () => {
    const user = userEvent.setup();
    await arrive();

    await choose(user, 'family');
    await user.press(screen.getByTestId(kitTestIDs.peopleMore));
    expect(
      screen.getByText(t('labels.peopleCount', { count: 5 })),
    ).toBeTruthy();

    for (let i = 0; i < 4; i++) {
      await user.press(screen.getByTestId(kitTestIDs.peopleFewer));
    }
    expect(
      screen.getByText(t('labels.peopleCount', { count: 3 })),
    ).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('keeps the answer when the person comes back, and takes a new one', async () => {
    const user = userEvent.setup();
    const server = await arrive();
    await choose(user, 'two');
    await pressContinue(user);
    await sent(server);

    act(() => navigationRef.goBack());
    expect(checked('two')).toBe(true);
    await pressContinue(user);
    expect((await sent(server, 2))[1]).toEqual({ input: { cooksFor: 2 } });
    expect(dietaryStep()).toBeVisible();

    act(() => navigationRef.goBack());
    await choose(user, 'one');
    await pressContinue(user);
    await sent(server, 3);
    expect(recordedCooksFor()).toBe(1);
  });

  it('records and sends nothing when skipped', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await choose(user, 'two');
    await user.press(
      screen.getByTestId(
        onboardingTestIDs.skipButton(onboardingTestIDs.householdScreen),
      ),
    );

    expect(recordedCooksFor()).toBeNull();
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([]);
    expect(dietaryStep()).toBeVisible();
  });
});
