import { act, screen, userEvent, within } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { anAccount, type RestrictionSeed } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { restrictionSaves } from '#/test-utils/builders/restrictions';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import {
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';
import { useStore } from '#store';
import { lightTheme } from '#theme/themes';
import { profileTestIDs } from '#features/profile/testIDs';
import { CommonlyAvoidedFoodsDocument } from '#features/profile/hooks/useFoodSearch.generated';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import { onboardingScreens } from '../registration';

const t = translateIn('onboarding');
const tProfile = translateIn('profile');

/** Offline, each answer is queued: the queue answers with no payload. */
const queueing = () =>
  new EdgeServer()
    .answers(AddDietaryRestrictionDocument, { addRestriction: null })
    .answers(RemoveDietaryRestrictionDocument, { removeRestriction: null })
    .answers(BulkUpdateDietaryRestrictionsDocument, {
      bulkUpdateRestrictions: null,
    })
    .answers(UpdateDietaryProfileDocument, { updateDietaryProfile: null })
    .answers(CommonlyAvoidedFoodsDocument, {
      itemsConnection: { edges: [{ node: { id: 'bacon', name: 'Bacon' } }] },
    });

/** The step after the household's, or opened from the summary to change it. */
async function arrive({
  restrictions = [],
  homes = [],
  server = queueing(),
  fromSummary = false,
}: {
  restrictions?: readonly RestrictionSeed[];
  /** The homes the person is in. */
  homes?: readonly Seed[];
  server?: EdgeServer;
  fromSummary?: boolean;
} = {}) {
  renderScreenOnDevice(
    onboardingScreens.Dietary,
    fromSummary
      ? { name: 'Dietary', params: { returnTo: 'OnboardingComplete' } }
      : { name: 'Dietary' },
    {
      from: { name: fromSummary ? 'OnboardingComplete' : 'Household' },
      screens: { Receipt: standIn },
      seed: [
        anAccount({
          id: 'user-1',
          dietaryProfile: { id: 'dp-1' },
          restrictions,
        }),
        ...homes,
      ],
      link: server.link,
    },
  );
  await act(async () => undefined);
  return server;
}

const primary = () =>
  within(screen.getByTestId(onboardingTestIDs.footer)).getByRole('button');

const tap = (user: ReturnType<typeof userEvent.setup>, label: string) =>
  user.press(screen.getByText(label));

async function continueStep(user: ReturnType<typeof userEvent.setup>) {
  await user.press(primary());
  await act(async () => undefined);
}

const added = (server: EdgeServer) =>
  server.requestsFor(AddDietaryRestrictionDocument).map(({ input }) => input);

/** The receipt step, which follows as setup left a pantry. */
const receiptStep = () => screen.queryByText('Receipt');

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ selectedPantryId: 'pantry-1' });
});

afterEach(() => useStore.setState({ selectedPantryId: null }));

describe('DietaryStepScreen — the primary button and the notices', () => {
  it('reads "Nothing to avoid" with nothing picked, and saves nothing', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    expect(primary()).toHaveTextContent('Nothing to avoid');
    await continueStep(user);

    expect(server.received).toEqual([]);
    expect(receiptStep()).toBeVisible();
  });

  it('says how many choices it saves', async () => {
    const user = userEvent.setup();
    await arrive();

    await tap(user, t('recipes.intolerance.PEANUT'));
    await tap(user, t('labels.vegetarian'));

    expect(primary()).toHaveTextContent('Save 2 choices');
  });

  it('shows its notices after the choices', async () => {
    await arrive();

    const tree = JSON.stringify(screen.toJSON());
    expect(tree.indexOf(t('onBoarding.dietaryFoodsTitle'))).toBeLessThan(
      tree.indexOf(t('dietaryAlerts.checkLabel')),
    );
  });

  it('says alerts can be wrong, in body text', async () => {
    await arrive();

    expect(screen.getByText(t('dietaryAlerts.checkLabel'))).toHaveStyle(
      lightTheme.type.body,
    );
  });

  it('names the homes that see the answers', async () => {
    await arrive({
      homes: [
        aHome({ id: 'home-1', name: 'Maya Home', isSharingDietaryNeeds: true }),
        aHome({ id: 'home-2', name: 'Beach House' }),
      ],
    });

    expect(
      screen.getByText(
        t('onBoarding.dietarySharedWith', { homes: 'Maya Home' }),
      ),
    ).toBeTruthy();
  });

  it('says how sharing works when no home is shared', async () => {
    await arrive({ homes: [aHome({ id: 'home-1', name: 'Maya Home' })] });

    expect(
      screen.getByText(t('onBoarding.dietarySharingGeneric')),
    ).toBeTruthy();
  });

  it('has no text field of its own, so the keyboard never covers Continue', async () => {
    await arrive();

    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('DietaryStepScreen', () => {
  it('lists the nine major US allergens first', async () => {
    await arrive();
    const firstNine = [
      'recipes.intolerance.DAIRY',
      'dietaryProfile.intolerances.egg',
      'recipes.intolerance.FISH',
      'recipes.intolerance.SHELLFISH',
      'recipes.intolerance.TREE_NUT',
      'recipes.intolerance.PEANUT',
      'recipes.intolerance.WHEAT',
      'recipes.intolerance.SOY',
      'recipes.intolerance.SESAME',
    ] as const;
    const labels = screen
      .getAllByRole('button')
      .map(node => within(node).queryByText(/./)?.props.children)
      .filter((text): text is string => typeof text === 'string')
      .filter(text => text !== t('labels.skip'));
    expect(labels.slice(0, 9)).toEqual(firstNine.map(key => t(key)));
  });

  it('starts with what was saved before a restart, and removes what is deselected', async () => {
    const user = userEvent.setup();
    const server = await arrive({
      restrictions: [
        { id: 'r-peanut', intolerance: 'PEANUT', severity: 'ALLERGY' },
        { id: 'r-veg', diet: 'VEGETARIAN' },
      ],
    });
    expect(primary()).toHaveTextContent('Save 2 choices');

    await tap(user, t('labels.vegetarian'));
    await continueStep(user);
    await server.answered(RemoveDietaryRestrictionDocument);

    expect(restrictionSaves(server)).toEqual([
      [{ removal: { id: 'r-veg', expectedSeverity: 'PREFERENCE' } }],
    ]);
  });

  it('saves a private religious diet beside a diet', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await tap(user, t('labels.vegetarian'));
    await tap(user, t('recipes.religiousDiet.KOSHER'));
    expect(
      screen.getByText(tProfile('dietaryProfile.religiousDietPrivate')),
    ).toBeTruthy();
    await continueStep(user);
    await server.answered(UpdateDietaryProfileDocument);

    expect(added(server)).toEqual([
      expect.objectContaining({ restrictionKind: { diet: 'VEGETARIAN' } }),
    ]);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      { input: { religiousDiet: 'KOSHER' } },
    ]);
  });

  it('clears the religious diet on a second tap', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await tap(user, t('recipes.religiousDiet.HALAL'));
    await tap(user, t('recipes.religiousDiet.HALAL'));
    await continueStep(user);

    expect(server.received).toEqual([]);
    expect(receiptStep()).toBeVisible();
  });

  it('saves peanuts as an allergy, and moves on', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await tap(user, t('recipes.intolerance.PEANUT'));
    await continueStep(user);
    await server.answered(AddDietaryRestrictionDocument);

    expect(added(server)).toEqual([
      expect.objectContaining({
        restrictionKind: { intolerance: 'PEANUT' },
        severity: 'ALLERGY',
      }),
    ]);
    expect(receiptStep()).toBeVisible();
  });

  it('saves milk as an intolerance once switched', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await tap(user, t('recipes.intolerance.DAIRY'));
    const control = screen.getByTestId(profileTestIDs.avoidReason('DAIRY'));
    await user.press(
      within(control).getByText(t('dietaryProfile.avoidSeverity.intolerance')),
    );
    await continueStep(user);
    await server.answered(AddDietaryRestrictionDocument);

    expect(added(server)).toEqual([
      expect.objectContaining({
        restrictionKind: { intolerance: 'DAIRY' },
        severity: 'INTOLERANCE',
      }),
    ]);
  });

  it('keeps one animal-food diet, with an eating style beside it', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await tap(user, t('labels.vegetarian'));
    await tap(user, t('recipes.diet.KETO'));
    await tap(user, t('labels.vegan'));
    await continueStep(user);
    await server.answered(BulkUpdateDietaryRestrictionsDocument);

    expect(restrictionSaves(server)).toMatchObject([
      [
        { newRestriction: { restrictionKind: { diet: 'KETO' } } },
        { newRestriction: { restrictionKind: { diet: 'VEGAN' } } },
      ],
    ]);
  });

  it('adds a food from the avoid sheet, with the severity it chose', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await user.press(screen.getByTestId(onboardingTestIDs.dietaryAddFood));
    await server.answered(CommonlyAvoidedFoodsDocument);
    await user.press(
      within(
        screen.getByTestId(profileTestIDs.foodCandidate('bacon')),
      ).getByText('Bacon'),
    );
    await user.press(
      within(screen.getByTestId(profileTestIDs.avoidReason('bacon'))).getByText(
        t('dietaryProfile.avoidSeverity.allergy'),
      ),
    );
    await user.press(screen.getByRole('button', { name: t('labels.done') }));
    expect(primary()).toHaveTextContent('Save 1 choice');
    await continueStep(user);
    await server.answered(AddDietaryRestrictionDocument);

    expect(added(server)).toEqual([
      expect.objectContaining({
        restrictionKind: { itemId: 'bacon' },
        severity: 'ALLERGY',
      }),
    ]);
  });

  it('saves nothing when skipped', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await tap(user, t('recipes.intolerance.PEANUT'));
    await user.press(
      screen.getByTestId(
        onboardingTestIDs.skipButton(onboardingTestIDs.dietaryScreen),
      ),
    );

    expect(server.received).toEqual([]);
    expect(receiptStep()).toBeVisible();
  });

  it('stays on the step and shows an answer as another device changed it since', async () => {
    const user = userEvent.setup();
    const server = queueing().answers(RemoveDietaryRestrictionDocument, {
      removeRestriction: {
        __typename: 'ConflictError',
        code: 'VERSION_CONFLICT',
      },
    });
    const milk = { id: 'r-milk', intolerance: 'DAIRY' } as const;
    await arrive({
      server,
      restrictions: [{ ...milk, severity: 'INTOLERANCE' }],
    });
    await user.press(
      screen.getByRole('button', { name: t('recipes.intolerance.DAIRY') }),
    );
    await act(async () =>
      seedDevice(
        anAccount({
          id: 'user-1',
          dietaryProfile: { id: 'dp-1' },
          restrictions: [{ ...milk, severity: 'ALLERGY' }],
        }),
      ),
    );
    await continueStep(user);
    await server.answered(RemoveDietaryRestrictionDocument);

    expect(restrictionSaves(server)).toEqual([
      [{ removal: { id: 'r-milk', expectedSeverity: 'INTOLERANCE' } }],
    ]);
    expect(
      await screen.findByText(t('errors.changedElsewhereLatestShown')),
    ).toBeVisible();
    expect(
      within(screen.getByTestId(profileTestIDs.avoidReason('DAIRY'))).getByRole(
        'radio',
        {
          name: t('dietaryProfile.avoidSeverity.allergy'),
          checked: true,
        },
      ),
    ).toBeVisible();
    expect(receiptStep()).toBeNull();
  });

  it('stays on the step and says so when a choice is refused', async () => {
    const user = userEvent.setup();
    const server = await arrive({
      server: queueing().answers(AddDietaryRestrictionDocument, {
        addRestriction: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          issues: [],
        },
      }),
    });

    await tap(user, t('recipes.intolerance.PEANUT'));
    await continueStep(user);
    await server.answered(AddDietaryRestrictionDocument);

    expect(screen.getByText(t('onBoarding.dietarySaveFailed'))).toBeTruthy();
    expect(receiptStep()).toBeNull();
  });

  describe('opened from the completion summary', () => {
    it('saves, then returns to the summary', async () => {
      const user = userEvent.setup();
      const server = await arrive({ fromSummary: true });

      await tap(user, t('recipes.intolerance.PEANUT'));
      await continueStep(user);
      await server.answered(AddDietaryRestrictionDocument);

      expect(added(server)).toHaveLength(1);
      expect(screen.getByText('OnboardingComplete')).toBeVisible();
      expect(receiptStep()).toBeNull();
    });

    it('offers no Skip, since the answer is only being changed', async () => {
      await arrive({ fromSummary: true });

      expect(
        screen.queryByTestId(
          onboardingTestIDs.skipButton(onboardingTestIDs.dietaryScreen),
        ),
      ).toBeNull();
    });
  });
});
