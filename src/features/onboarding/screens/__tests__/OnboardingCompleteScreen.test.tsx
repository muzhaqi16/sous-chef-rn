import {
  act,
  fireEvent,
  renderHook,
  screen,
} from '@testing-library/react-native';
import { withTiming } from 'react-native-reanimated';
import { translateIn } from '#i18n';
import { requirePlatform } from '#platform/install';
import { useStore } from '#store';
import { anAccount } from '#/test-utils/builders/account';
import { aHome, noHomes } from '#/test-utils/builders/home';
import { aPantry } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aUsualStore, type UsualStoreSeed } from '#/test-utils/builders/store';
import { CompleteOnboardingDocument } from '#operations/auth/user.generated';
import { EnableHomeJoinLinkDocument } from '#operations/home/home.generated';
import { UpdateDietaryProfileDocument } from '#operations/user/user.generated';
import { shareUrl } from '#native/share';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
} from '#features/onboarding/store/onboardingProgressStore';
import {
  startTutorialSession,
  useTutorialSession,
} from '#hooks/app/tutorialSession';
import { kitTestIDs } from '#components/testIDs';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import { onboardingScreens } from '../registration';

const t = translateIn('onboarding');
const tCatalog = translateIn('catalog');

jest.mock('#native/share');

// Read before any test spies on it, so a second spy never calls the first.
const resolved = Intl.DateTimeFormat.prototype.resolvedOptions;

/** The device's locale, which names its region. */
function deviceIn(locale: string) {
  jest
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...resolved.call(this), locale };
    });
}

const ME = 'user-1';
const HOME = 'home-1';
const LINK = 'https://app.souschef.dev/join-home/ABC123';

/** The server makes the home's link. */
const enablingLink = (server: EdgeServer) =>
  server.answers(EnableHomeJoinLinkDocument, {
    enableHomeJoinLink: {
      __typename: 'UpdateHomePayload',
      home: {
        __typename: 'Home',
        id: HOME,
        joinCode: 'ABC123',
        joinLink: { __typename: 'ShareLink', universal: LINK },
      },
    },
  });

/** The server refuses to make one. */
const refusingLink = (server: EdgeServer) =>
  server.answers(EnableHomeJoinLinkDocument, {
    enableHomeJoinLink: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      message: 'No link.',
      issues: [],
    },
  });

/**
 * Completes onboarding, makes the home's link and queues a household size,
 * as the API and the offline queue answer them.
 */
const answering = () =>
  enablingLink(
    new EdgeServer()
      .answers(CompleteOnboardingDocument, {
        completeOnboarding: {
          __typename: 'CompleteOnboardingPayload',
          user: { __typename: 'User', id: ME, isOnboarded: true },
        },
      })
      .answers(UpdateDietaryProfileDocument, { updateDietaryProfile: null }),
  );

interface Visit {
  /** The steps answered on the way here. */
  done?: Partial<typeof initialOnboardingProgress>;
  /** A home and pantry, and a shopping list, made at sign-up. */
  homeAndPantry?: boolean;
  shoppingList?: boolean;
  firstName?: string;
  isEmailVerified?: boolean;
  signedIn?: boolean;
  stores?: readonly UsualStoreSeed[];
  server?: EdgeServer;
}

/** The screen at the end of onboarding, over the household's state. */
async function arrive({
  done = {},
  homeAndPantry = true,
  shoppingList = true,
  firstName,
  isEmailVerified = true,
  signedIn = true,
  stores = [],
  server = answering(),
}: Visit = {}) {
  useStore.setState({
    user: signedIn
      ? {
          id: ME,
          email: 'cook@example.com',
          isEmailVerified,
          isOnboarded: false,
          ...(firstName ? { firstName } : {}),
        }
      : null,
    selectedHomeId: null,
    selectedPantryId: null,
    selectedShoppingListId: shoppingList ? 'list-1' : null,
  });
  useOnboardingProgressStore.setState({
    ...initialOnboardingProgress,
    ...done,
  });
  const seed: Seed[] = homeAndPantry
    ? [
        aHome({ id: HOME, pantries: ['pantry-1'] }),
        aPantry({ id: 'pantry-1', homeId: HOME, selected: true }),
      ]
    : [noHomes];
  if (signedIn) {
    seed.push(
      anAccount({
        dietaryProfile: { id: 'profile-1', cooksFor: done.cooksFor ?? null },
        isEmailVerified,
      }),
    );
  }
  seed.push(...stores.map(aUsualStore));
  renderScreenOnDevice(
    onboardingScreens.OnboardingComplete,
    { name: 'OnboardingComplete' },
    {
      screens: { Dietary: standIn, OnboardingStores: standIn },
      seed,
      link: server.link,
    },
  );
  await act(async () => undefined);
  return server;
}

/** The summary's lines in order, read off their bullets. */
const summaryLines = () =>
  screen.getAllByText(/^• /).map(node => String(node.props.children).slice(2));

const getStarted = () =>
  fireEvent.press(screen.getByRole('button', { name: t('labels.getStarted') }));

const invite = () =>
  fireEvent.press(screen.getByText(t('onBoarding.inviteHousehold')));

/** Resolves with what the share sheet was handed, once it is. */
const shared = () =>
  new Promise<Parameters<typeof shareUrl>>(resolve => {
    jest.mocked(shareUrl).mockImplementation(async (...args) => {
      resolve(args);
      return true;
    });
  });

/** The store picker, opened for the user's home. */
const storePicker = () => screen.queryByText(/^OnboardingStores/);

const usualStore = (
  id: string,
  name: string,
  addedVia: UsualStoreSeed['addedVia'] = 'PICKED',
): UsualStoreSeed => ({
  store: { id, name },
  addedVia,
  lastUsedAt: addedVia === 'RECEIPT' ? '2026-11-01T12:00:00.000Z' : null,
});

beforeEach(() => {
  jest.clearAllMocks();
  startTutorialSession();
  jest.mocked(shareUrl).mockResolvedValue(true);
  useStore.setState({ isOnline: true, apiReachable: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  useStore.setState({ user: null, selectedShoppingListId: null });
});

describe('finishing', () => {
  it('marks the user onboarded and lands without asking anything', async () => {
    const server = await arrive();

    getStarted();
    await server.answered(CompleteOnboardingDocument);

    expect(useStore.getState().user?.isOnboarded).toBe(true);
    expect(
      renderHook(() => useTutorialSession()).result.current.onboardingFinished,
    ).toBe(true);
  });

  it('is busy while completing, so a second press sends nothing', async () => {
    const server = await arrive({
      server: answering().holds(CompleteOnboardingDocument),
    });

    getStarted();
    await server.receives(CompleteOnboardingDocument);
    getStarted();
    await server.release(CompleteOnboardingDocument);
    await server.answered(CompleteOnboardingDocument);

    expect(server.requestsFor(CompleteOnboardingDocument)).toHaveLength(1);
  });

  it('stays and says why when completing is refused', async () => {
    const server = await arrive({
      server: answering().answers(CompleteOnboardingDocument, {
        completeOnboarding: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'Onboarding could not be completed.',
          issues: [],
        },
      }),
    });

    getStarted();
    await server.answered(CompleteOnboardingDocument);

    expect(
      screen.getByText(t('onBoarding.completeOnboardingError')),
    ).toBeTruthy();
    expect(useStore.getState().user?.isOnboarded).toBe(false);
  });

  it('without an account, says so and sends nothing', async () => {
    const server = await arrive({ signedIn: false });

    getStarted();

    expect(screen.getByText(t('onBoarding.userNotFoundError'))).toBeTruthy();
    expect(server.requestsFor(CompleteOnboardingDocument)).toEqual([]);
  });
});

describe('the celebration', () => {
  it('greets the user by first name, with a check and one success haptic', async () => {
    const success = jest.spyOn(requirePlatform('haptics'), 'success');
    await arrive({ firstName: 'Nora' });

    expect(
      screen.getByText(t('onBoarding.completeTitleNamed', { name: 'Nora' })),
    ).toBeTruthy();
    expect(screen.getByTestId(onboardingTestIDs.completionCheck)).toBeTruthy();
    expect(success).toHaveBeenCalledTimes(1);
  });

  it('greets without a name when the account has none', async () => {
    await arrive();

    expect(screen.getByText(t('onBoarding.completeTitle'))).toBeTruthy();
  });

  // Reanimated finishes an animation at once under the OS setting when the
  // call passes no override (react-native-reanimated 4.9.0; no probe).
  it('leaves Reduce Motion to the device, so the check shows complete', async () => {
    await arrive();

    expect(withTiming).toHaveBeenCalled();
    for (const [, config] of jest.mocked(withTiming).mock.calls) {
      expect(config).not.toHaveProperty('reduceMotion');
    }
  });
});

describe('the summary', () => {
  it('lists every step done, after saying the home is ready', async () => {
    await arrive({
      done: { cooksFor: 2, dietarySaved: true, receiptItems: 7 },
    });

    expect(summaryLines()).toEqual([
      t('onBoarding.summaryHomeReady'),
      t('onBoarding.summaryCooksFor', { count: 2 }),
      t('onBoarding.summaryDietarySaved'),
      t('onBoarding.summaryReceiptItems', { count: 7 }),
    ]);
    expect(screen.getByText(t('onBoarding.completeSubtitle'))).toBeTruthy();
  });

  it.each([
    {
      made: 'a home and pantry without a list',
      shoppingList: false,
      line: 'onBoarding.summaryHomeAndPantry',
    },
    {
      made: 'a list without a home',
      homeAndPantry: false,
      line: 'onBoarding.summaryShoppingList',
    },
  ] as const)('says so for $made', async ({ line, ...made }) => {
    await arrive(made);

    expect(summaryLines()).toEqual([t(line)]);
  });

  it('leaves out a skipped dietary step and a receipt with nothing added', async () => {
    await arrive({ done: { cooksFor: 1, receiptItems: 0 } });

    expect(summaryLines()).toEqual([
      t('onBoarding.summaryHomeReady'),
      t('onBoarding.summaryCooksFor', { count: 1 }),
    ]);
  });

  it('names staples picked instead of a receipt, and shows no recipes', async () => {
    await arrive({ done: { stapleItems: 12 } });

    expect(summaryLines()).toEqual([
      t('onBoarding.summaryHomeReady'),
      t('onBoarding.summaryStapleItems', { count: 12 }),
    ]);
    // The pantry's recipes are on Today, one tap away, so the offers stay
    // above the fold here.
    expect(screen.queryByText(t('labels.basedOnPantry'))).toBeNull();
  });

  it('with nothing set up, says so and lists nothing', async () => {
    await arrive({ homeAndPantry: false, shoppingList: false });

    expect(screen.getByText(t('onBoarding.readyToStart'))).toBeTruthy();
    expect(screen.getByText(t('onBoarding.nothingSetUp'))).toBeTruthy();
    expect(screen.queryByText(t('onBoarding.summaryLead'))).toBeNull();
    expect(screen.queryAllByText(/^• /)).toHaveLength(0);
  });
});

describe('changing an answer from the summary', () => {
  it('saves each step of the stepper, from the last one', async () => {
    const server = await arrive({ done: { cooksFor: 4 } });

    fireEvent.press(
      screen.getByTestId(onboardingTestIDs.summaryLine('household')),
    );
    // Two taps before the first save lands: the second steps from the first.
    fireEvent.press(screen.getByTestId(kitTestIDs.peopleFewer));
    fireEvent.press(screen.getByTestId(kitTestIDs.peopleFewer));
    await server.answered(UpdateDietaryProfileDocument, 2);

    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      { input: { cooksFor: 3 } },
      { input: { cooksFor: 2 } },
    ]);
    expect(summaryLines()).toContain(
      t('onBoarding.summaryCooksFor', { count: 2 }),
    );
    expect(useOnboardingProgressStore.getState().cooksFor).toBe(2);
  });

  it('opens the dietary step, which returns here once saved', async () => {
    await arrive({ done: { dietarySaved: true } });

    fireEvent.press(
      screen.getByTestId(onboardingTestIDs.summaryLine('dietary')),
    );

    expect(
      screen.getByText(
        standInText('Dietary', { returnTo: 'OnboardingComplete' }),
      ),
    ).toBeVisible();
  });

  it('leaves the home and kitchen lines as they are', async () => {
    await arrive({ done: { stapleItems: 3 } });

    expect(
      screen.queryByTestId(onboardingTestIDs.summaryLine('home')),
    ).toBeNull();
    expect(
      screen.queryByTestId(onboardingTestIDs.summaryLine('staples')),
    ).toBeNull();
  });
});

describe('the invite link', () => {
  it('shares the home\'s link for "two of us"', async () => {
    await arrive({ done: { cooksFor: 2 } });
    const sheet = shared();

    invite();

    await expect(sheet).resolves.toEqual([
      LINK,
      t('homeDetail.shareLinkMessage'),
    ]);
  });

  it('offers no invite for "just me"', async () => {
    await arrive({ done: { cooksFor: 1 } });

    expect(screen.queryByTestId(onboardingTestIDs.invite)).toBeNull();
  });

  it('stops at the email gate for an unverified account', async () => {
    const server = await arrive({
      done: { cooksFor: 3 },
      isEmailVerified: false,
    });

    invite();
    await act(async () => undefined);

    expect(server.requestsFor(EnableHomeJoinLinkDocument)).toEqual([]);
    expect(shareUrl).not.toHaveBeenCalled();
  });

  it('says so when no link could be made, and finishing still works', async () => {
    const server = await arrive({
      done: { cooksFor: 2 },
      server: refusingLink(answering()),
    });

    invite();
    await server.answered(EnableHomeJoinLinkDocument);
    expect(screen.getByText(t('onBoarding.inviteFailed'))).toBeTruthy();
    getStarted();
    await server.answered(CompleteOnboardingDocument);

    expect(useStore.getState().user?.isOnboarded).toBe(true);
  });

  it('clears the failure once a retry shares the link', async () => {
    const server = refusingLink(answering());
    await arrive({ done: { cooksFor: 2 }, server });
    invite();
    await server.answered(EnableHomeJoinLinkDocument);
    enablingLink(server);
    const sheet = shared();

    invite();
    await act(() => sheet);

    expect(screen.queryByText(t('onBoarding.inviteFailed'))).toBeNull();
  });
});

describe('the store card', () => {
  const offer = () => screen.queryByText(t('onBoarding.addStores'));

  it('finishes without it, showing no zip code, location prompt or store list', async () => {
    const server = await arrive();
    expect(offer()).toBeTruthy();

    getStarted();
    await server.answered(CompleteOnboardingDocument);

    expect(useStore.getState().user?.isOnboarded).toBe(true);
    expect(storePicker()).toBeNull();
    expect(screen.queryByText(tCatalog('storePicker.zipLabel'))).toBeNull();
    expect(screen.queryByText(tCatalog('storePicker.nearMe'))).toBeNull();
    expect(screen.queryByText(tCatalog('storePicker.nearMeTitle'))).toBeNull();
  });

  it("opens the store picker for the user's home, asking nothing of the device", async () => {
    const location = requirePlatform('approximateLocation');
    const access = jest.spyOn(location, 'access');
    const requestAccess = jest.spyOn(location, 'requestAccess');
    await arrive();

    fireEvent.press(screen.getByText(t('onBoarding.addStores')));

    expect(storePicker()).toHaveTextContent(
      `OnboardingStores {"homeId":"${HOME}"}`,
    );
    expect(storePicker()).toBeVisible();
    expect(access).not.toHaveBeenCalled();
    expect(requestAccess).not.toHaveBeenCalled();
  });

  it('is not offered without a home', async () => {
    await arrive({ homeAndPantry: false });

    expect(screen.queryByTestId(onboardingTestIDs.stores)).toBeNull();
  });

  it('is offered whatever the device region', async () => {
    deviceIn('it-IT');
    await arrive();

    expect(offer()).toBeTruthy();
  });

  it('is not offered while the API is unavailable, and the rest stays', async () => {
    useStore.setState({ isOnline: false });
    await arrive();

    expect(screen.queryByTestId(onboardingTestIDs.stores)).toBeNull();
    expect(summaryLines()).toEqual([t('onBoarding.summaryHomeReady')]);
    expect(screen.getByText(t('labels.getStarted'))).toBeTruthy();
  });

  it('names the stores picked from it, once back, and offers to add more', async () => {
    await arrive();
    expect(offer()).toBeTruthy();

    act(() => {
      aUsualStore(usualStore('s-aldi', 'ALDI')).land();
      aUsualStore(usualStore('s-sal', 'Save-A-Lot')).land();
    });

    expect(
      screen.getByText(
        t('onBoarding.yourStores', { names: 'ALDI, Save-A-Lot' }),
      ),
    ).toBeTruthy();
    expect(offer()).toBeNull();
    expect(screen.getByText(t('onBoarding.addMoreStores'))).toBeTruthy();
  });

  it("counts a scanned receipt's store among them", async () => {
    await arrive({
      stores: [
        usualStore('s-ge', 'Giant Eagle', 'RECEIPT'),
        usualStore('s-aldi', 'ALDI'),
      ],
    });

    expect(
      screen.getByText(
        t('onBoarding.yourStores', { names: 'Giant Eagle, ALDI' }),
      ),
    ).toBeTruthy();
  });

  it('names three, then counts the rest', async () => {
    await arrive({
      stores: [
        usualStore('s-ge', 'Giant Eagle', 'RECEIPT'),
        usualStore('s-aldi', 'ALDI'),
        usualStore('s-sal', 'Save-A-Lot'),
        usualStore('s-coop', 'East End Food Co-op'),
        usualStore('s-tj', "Trader Joe's"),
      ],
    });

    expect(
      screen.getByText(
        t('onBoarding.yourStoresAndMore', {
          names: 'Giant Eagle, ALDI, Save-A-Lot',
          count: 2,
        }),
      ),
    ).toBeTruthy();
  });
});
