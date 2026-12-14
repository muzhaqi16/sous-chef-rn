import React from 'react';
import { CommonActions, StackActions } from '@react-navigation/native';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { t } from '#i18n';
import { anAccount, type RestrictionSeed } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import type { Seed } from '#/test-utils/builders/seed';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import {
  AddDietaryRestrictionDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';
import { useStore } from '#store';
import { profileTestIDs } from '#features/profile/testIDs';
import { CommonlyAvoidedFoodsDocument } from '#features/profile/ui/useAvoidFoodSearch.generated';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import { DietaryStepScreen } from '../DietaryStepScreen';

jest.mock('#hooks/navigation/useAppNavigation');

/** Offline, each answer is queued: the queue answers with no payload. */
const queueing = () =>
  new EdgeServer()
    .answers(AddDietaryRestrictionDocument, { addRestriction: null })
    .answers(RemoveDietaryRestrictionDocument, { removeRestriction: null })
    .answers(UpdateDietaryProfileDocument, { updateDietaryProfile: null })
    .answers(CommonlyAvoidedFoodsDocument, {
      itemsConnection: { edges: [{ node: { id: 'bacon', name: 'Bacon' } }] },
    });

type Route = React.ComponentProps<typeof DietaryStepScreen>['route'];

async function arrive({
  restrictions = [],
  homes = [],
  server = queueing(),
  route,
}: {
  restrictions?: readonly RestrictionSeed[];
  /** The homes the person is in. */
  homes?: readonly Seed[];
  server?: EdgeServer;
  route?: Route;
} = {}) {
  renderOnDevice(<DietaryStepScreen route={route} />, {
    seed: [
      anAccount({ id: 'user-1', dietaryProfile: { id: 'dp-1' }, restrictions }),
      ...homes,
    ],
    link: server.link,
  });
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

/** The receipt step follows, as setup left a pantry. */
const movedOn = () => jest.mocked(CommonActions.navigate).mock.calls;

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
    expect(movedOn()).toEqual([['Receipt']]);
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
    expect(tree.indexOf(t('dietaryProfile.avoidTitle'))).toBeLessThan(
      tree.indexOf(t('dietaryAlerts.checkLabel')),
    );
  });

  it('says alerts can be wrong, in body text', async () => {
    await arrive();

    expect(
      screen.UNSAFE_getByProps({
        role: 'body',
        children: t('dietaryAlerts.checkLabel'),
      }),
    ).toBeTruthy();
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

    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([
      { input: { id: 'r-veg' } },
    ]);
    expect(added(server)).toEqual([]);
  });

  it('saves a private religious diet beside a diet', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await tap(user, t('labels.vegetarian'));
    await tap(user, t('recipes.religiousDiet.KOSHER'));
    expect(
      screen.getByText(t('dietaryProfile.religiousDietPrivate')),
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
    expect(movedOn()).toEqual([['Receipt']]);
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
    expect(movedOn()).toEqual([['Receipt']]);
  });

  it('saves milk as an intolerance once switched', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await tap(user, t('recipes.intolerance.DAIRY'));
    const control = screen.getByTestId(
      onboardingTestIDs.dietarySeverity('DAIRY'),
    );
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
    await server.answered(AddDietaryRestrictionDocument, 2);

    expect(added(server)).toEqual([
      expect.objectContaining({ restrictionKind: { diet: 'KETO' } }),
      expect.objectContaining({ restrictionKind: { diet: 'VEGAN' } }),
    ]);
  });

  it('adds a food from the avoid sheet, with the severity it chose', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await user.press(screen.getByTestId(onboardingTestIDs.dietaryAddFood));
    await user.press(
      within(screen.getByTestId(profileTestIDs.avoidSeverity)).getByText(
        t('dietaryProfile.avoidSeverity.allergy'),
      ),
    );
    await server.answered(CommonlyAvoidedFoodsDocument);
    await user.press(
      within(
        screen.getByTestId(profileTestIDs.avoidCandidate('bacon')),
      ).getByText('Bacon'),
    );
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
    expect(movedOn()).toEqual([['Receipt']]);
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
    expect(movedOn()).toEqual([]);
  });

  describe('opened from the completion summary', () => {
    const fromSummary = { params: { returnTo: 'OnboardingComplete' as const } };

    it('saves, then returns to the summary', async () => {
      const user = userEvent.setup();
      const server = await arrive({ route: fromSummary });

      await tap(user, t('recipes.intolerance.PEANUT'));
      await continueStep(user);
      await server.answered(AddDietaryRestrictionDocument);

      expect(added(server)).toHaveLength(1);
      expect(useAppNavigation().navigation.dispatch).toHaveBeenCalledWith(
        StackActions.pop(),
      );
      expect(movedOn()).toEqual([]);
    });

    it('offers no Skip, since the answer is only being changed', async () => {
      await arrive({ route: fromSummary });

      expect(
        screen.queryByTestId(
          onboardingTestIDs.skipButton(onboardingTestIDs.dietaryScreen),
        ),
      ).toBeNull();
    });
  });
});
