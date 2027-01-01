import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import {
  anAccount,
  dislikesNotRead,
  theDislikedFoods,
  type DietaryProfileSeed,
  type RestrictionSeed,
} from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome, noHomes } from '#/test-utils/builders/home';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  queueDrained,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  restrictionSaves,
  restrictionsAnswered,
} from '#/test-utils/builders/restrictions';
import { seedDevice } from '#/test-utils/builders/seed';
import { inLanguage } from '#/test-utils/inLanguage';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { kitTestIDs } from '#components/testIDs';
import { alertService } from '#services/alertService';
import {
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
  UpdateDietaryRestrictionDocument,
} from '#operations/user/user.generated';
import { toastService } from '#services/toastService';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { profileTestIDs } from '#features/profile/testIDs';
import { UpdateFoodDislikeDocument } from '#features/profile/hooks/useFoodDislikes.generated';
import {
  CommonlyAvoidedFoodsDocument,
  SearchCatalogFoodsDocument,
} from '#features/profile/hooks/useFoodSearch.generated';
import { SEARCH_QUIET_MS } from '#features/profile/ui/FoodPicker';
import { DietaryProfileScreen } from '../DietaryProfileScreen';

const t = translateIn('profile');

const PROFILE: DietaryProfileSeed = { id: 'profile-1', cooksFor: 2 };

interface Visit {
  profile?: DietaryProfileSeed;
  /** False: a sign-in landed the account's row, its feed still unread. */
  accountHeld?: boolean;
  homes?: string[];
  restrictions?: readonly RestrictionSeed[];
  /** The foods the person doesn't like. */
  disliked?: readonly { id: string; name: string }[];
  /** False: an app update has just added the list of them. */
  dislikesRead?: boolean;
  server?: EdgeServer;
  /** Writes pass through the app's queue, which keeps one that never arrived. */
  queued?: boolean;
}

/** The screen over a vegetarian's profile; the server answers as `server` does. */
async function openDietary({
  profile = PROFILE,
  accountHeld = true,
  homes = [],
  restrictions = [{ id: 'r-veg', diet: 'VEGETARIAN' }],
  disliked = [],
  dislikesRead = true,
  server = new EdgeServer(),
  queued = false,
}: Visit = {}) {
  renderOnDevice(<DietaryProfileScreen />, {
    seed: [
      ...(homes.length > 0
        ? homes.map(name => aHome({ id: `home-${name}`, name }))
        : [noHomes]),
      anAccount({
        dietaryProfile: profile,
        restrictions: accountHeld ? restrictions : [],
        held: accountHeld,
      }),
      theDislikedFoods('user-1', ...disliked),
      ...(dislikesRead ? [] : [dislikesNotRead('user-1')]),
    ],
    link: server.link,
    realLinks: queued,
  });
  await act(async () => undefined);
  return server;
}

/** As many foods as the list of those not liked holds. */
const aFullList = () =>
  Array.from({ length: 100 }, (_, index) => ({
    id: `food-${index}`,
    name: `Food ${index}`,
  }));

/** Presses a button of the last alert raised. */
async function answerAlert(text: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  const onPress = buttons?.find(button => button.text === text)?.onPress;
  if (!onPress) throw new Error(`no "${text}" in the last alert`);
  await act(async () => {
    onPress();
  });
}

const press = async (name: string) =>
  userEvent.setup().press(screen.getByRole('button', { name }));

/** Opens a restriction section's sheet, toggles `chips` and presses Done. */
async function pickIn(section: string, chips: string[]) {
  await press(t('labels.addNamed', { name: section }));
  for (const chip of chips) await press(chip);
  await press(t('labels.done'));
}

/** Types a food's name in the open sheet, and waits for the catalog's answer. */
async function searchFoods(server: EdgeServer, term: string, times = 1) {
  jest.useFakeTimers();
  fireEvent.changeText(
    screen.getByTestId(profileTestIDs.foodSearchInput),
    term,
  );
  await act(() => jest.advanceTimersByTimeAsync(SEARCH_QUIET_MS));
  await act(() => jest.advanceTimersByTimeAsync(0));
  jest.useRealTimers();
  await server.answered(SearchCatalogFoodsDocument, times);
}

/** A server whose catalog finds `foods`, for any term. */
const finding = (...foods: readonly { id: string; name: string }[]) =>
  new EdgeServer().answers(SearchCatalogFoodsDocument, {
    searchItemsConnection: { edges: foods.map(node => ({ node })) },
  });

/** A server that saves the profile as it stands. */
const savingProfile = () =>
  new EdgeServer().answers(UpdateDietaryProfileDocument, {
    updateDietaryProfile: {
      __typename: 'UpdateDietaryProfilePayload',
      dietaryProfile: {
        __typename: 'DietaryProfile',
        ...PROFILE,
        user: {
          __typename: 'User',
          id: 'user-1',
          dietaryProfile: { __typename: 'DietaryProfile', ...PROFILE },
        },
      },
    },
  });

/** A server whose every request for `document` fails to arrive. */
const failing = (document: Parameters<EdgeServer['fails']>[0]) =>
  new EdgeServer().fails(document, new Error('boom'));

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    isOnline: true,
    apiReachable: true,
  });
});

afterEach(() => {
  jest.useRealTimers();
  useStore.setState({ user: null });
});

/** The label each section's add or edit button carries, and its sheet's title. */
const SHEETS = [
  [
    t('labels.addNamed', { name: t('labels.diet') }),
    'dietaryProfile.dietSheetTitle',
  ],
  [
    t('labels.addNamed', { name: t('dietaryProfile.goalsTitle') }),
    'dietaryProfile.goalsSheetTitle',
  ],
  [
    t('labels.addNamed', { name: t('dietaryProfile.avoidListTitle') }),
    'dietaryProfile.avoidListTitle',
  ],
  [
    t('labels.addNamed', { name: t('dislikedFoods.title') }),
    'dislikedFoods.title',
  ],
  [
    t('a11y.editNamed', { name: t('labels.cookingPreferences') }),
    'labels.cookingPreferences',
  ],
  [
    t('a11y.editNamed', { name: t('macroTargets.title') }),
    'macroTargets.title',
  ],
] as const;

describe('the dietary profile', () => {
  it('holds one sheet open at a time', async () => {
    await openDietary();

    for (const [button, title] of SHEETS) {
      await press(button);

      const bars = screen.getAllByTestId(kitTestIDs.sheetBar);
      expect(bars).toHaveLength(1);
      expect(bars[0]).toHaveTextContent(t(title));
    }
  });

  it('lists what is held, saying how strict an allergy or intolerance is', async () => {
    await openDietary({
      restrictions: [
        { id: 'r-vegan', diet: 'VEGAN' },
        { id: 'r-gluten', diet: 'GLUTEN_FREE' },
        { id: 'r-carb', healthGoal: 'LOW_CARB', severity: 'GOAL' },
        { id: 'r-peanut', intolerance: 'PEANUT', severity: 'ALLERGY' },
        { id: 'r-dairy', intolerance: 'DAIRY', severity: 'INTOLERANCE' },
        { id: 'r-bacon', item: { id: 'bacon', name: 'Bacon' } },
      ],
    });

    for (const name of [
      'Vegan',
      'Gluten free',
      'Low carb',
      'Peanut (allergy)',
      'Dairy (intolerance)',
      'Bacon',
    ]) {
      expect(
        screen.getByRole('button', { name: t('a11y.removeNamed', { name }) }),
      ).toBeVisible();
    }
  });

  it('says what each empty section is for', async () => {
    await openDietary({ restrictions: [] });

    expect(screen.getByText(t('dietaryProfile.dietEmpty'))).toBeVisible();
    expect(screen.getByText(t('dietaryProfile.avoidEmpty'))).toBeVisible();
    expect(screen.getByText(t('dietaryProfile.goalsEmpty'))).toBeVisible();
  });

  it('says it is loading, never that nothing is avoided, until its restrictions are read', async () => {
    await openDietary({ accountHeld: false });

    expect(screen.getByText(t('dietary.loadingProfile'))).toBeVisible();
  });

  it('shows the cook time and targets set, and says when none are', async () => {
    await openDietary({
      profile: { ...PROFILE, maxCookTimeMinutes: 30, calorieTarget: 2000 },
    });

    // The editors repeat the labels, so the values set are what tell.
    expect(screen.getByText(/2000/)).toBeTruthy();
    expect(
      screen.queryByText(t('dietary.cookTimeEmpty')),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByText(t('dietary.macroTargetsEmpty')),
    ).not.toBeOnTheScreen();
  });

  it('says when no cook time or target is set', async () => {
    await openDietary();

    expect(screen.getByText(t('dietary.cookTimeEmpty'))).toBeTruthy();
    expect(screen.getByText(t('dietary.macroTargetsEmpty'))).toBeTruthy();
  });

  it('offers a sharing switch for each home, and none without one', async () => {
    await openDietary({ homes: ['Home', 'Cabin'] });

    expect(screen.getByText(t('dietary.sharedWith'))).toBeTruthy();
    expect(screen.getByText('Cabin')).toBeTruthy();
  });

  it('offers no sharing without an account', async () => {
    renderOnDevice(<DietaryProfileScreen />, {
      seed: [
        aHome({ id: 'home-1', name: 'Home' }),
        anAccount({ id: 'device-1', dietaryProfile: PROFILE }),
        aDeviceProfile({ id: 'device-1' }),
      ],
    });
    await act(async () => undefined);

    expect(screen.getByText(t('dietary.restrictions'))).toBeVisible();
    expect(screen.queryByText(t('dietary.sharedWith'))).not.toBeOnTheScreen();
  });

  it('offers no sharing without a home', async () => {
    await openDietary();

    expect(screen.queryByText(t('dietary.sharedWith'))).not.toBeOnTheScreen();
  });
});

describe('a restriction', () => {
  it('is removed once confirmed, by name', async () => {
    const server = await openDietary({
      server: new EdgeServer().holds(RemoveDietaryRestrictionDocument),
    });

    await press(t('a11y.removeNamed', { name: 'Vegetarian' }));
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.removeNamed', { name: 'Vegetarian' }),
      t('dietary.removeRestrictionConfirm'),
      expect.any(Array),
    );
    await answerAlert(t('labels.remove'));
    await server.receives(RemoveDietaryRestrictionDocument);

    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([
      { input: { id: 'r-veg', expectedSeverity: 'PREFERENCE' } },
    ]);
  });

  it.each([
    ['fails', new Error('boom'), t('dietary.removeRestrictionFailed')],
    [
      'finds it changed on another device',
      aRefusal('VERSION_CONFLICT'),
      t('errors.changedElsewhereLatestShown'),
    ],
  ])('says so when its removal %s', async (_case, answer, told) => {
    const server = await openDietary({
      server: new EdgeServer().fails(RemoveDietaryRestrictionDocument, answer),
    });
    await press(t('a11y.removeNamed', { name: 'Vegetarian' }));

    await answerAlert(t('labels.remove'));
    await server.answered(RemoveDietaryRestrictionDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      told,
    );
    expect(
      screen.getByRole('button', {
        name: t('a11y.removeNamed', { name: 'Vegetarian' }),
      }),
    ).toBeOnTheScreen();
  });

  describe('picked with others', () => {
    const PICKED = [t('recipes.diet.GLUTEN_FREE'), t('labels.lowFodmap')];
    const listed = () =>
      PICKED.filter(name =>
        screen.queryByRole('button', { name: t('a11y.removeNamed', { name }) }),
      );

    /** Takes every new restriction but a low-FODMAP one. */
    const refusingLowFodmap = (server = new EdgeServer()) =>
      server.answersFrom(BulkUpdateDietaryRestrictionsDocument, ({ input }) =>
        restrictionsAnswered(input, ({ newRestriction }) =>
          newRestriction?.restrictionKind.diet === 'LOW_FODMAP'
            ? 'VALIDATION_FAILED'
            : null,
        ),
      );

    it('is saved with them in one request, the sheet closing on it', async () => {
      const server = await openDietary({
        server: new EdgeServer().answersFrom(
          BulkUpdateDietaryRestrictionsDocument,
          ({ input }) => restrictionsAnswered(input),
        ),
      });

      await pickIn(t('labels.diet'), PICKED);
      await server.answered(BulkUpdateDietaryRestrictionsDocument);

      expect(restrictionSaves(server)).toMatchObject([
        [
          { newRestriction: { restrictionKind: { diet: 'GLUTEN_FREE' } } },
          { newRestriction: { restrictionKind: { diet: 'LOW_FODMAP' } } },
        ],
      ]);
      expect(listed()).toEqual(PICKED);
      expect(
        screen.queryByRole('button', { name: t('labels.done') }),
      ).not.toBeOnTheScreen();
    });

    it('is told when refused, the rest saved, and goes alone when picked again', async () => {
      const server = await openDietary({
        server: refusingLowFodmap().holds(AddDietaryRestrictionDocument),
      });

      await pickIn(t('labels.diet'), PICKED);
      await server.answered(BulkUpdateDietaryRestrictionsDocument);

      expect(alertService.alert).toHaveBeenLastCalledWith(
        t('labels.error'),
        t('dietaryProfile.updateDietFailed'),
      );
      expect(listed()).toEqual(PICKED.slice(0, 1));

      await pickIn(t('labels.diet'), PICKED.slice(1));
      await server.receives(AddDietaryRestrictionDocument);
      expect(restrictionSaves(server).slice(1)).toMatchObject([
        [{ newRestriction: { restrictionKind: { diet: 'LOW_FODMAP' } } }],
      ]);
    });

    it('is kept by itself, told by name, when its replay is refused', async () => {
      const server = await openDietary({
        server: refusingLowFodmap(
          new EdgeServer().fails(
            BulkUpdateDietaryRestrictionsDocument,
            new NetworkRequestError('Network request failed'),
            { times: 1 },
          ),
        ),
        queued: true,
      });
      await pickIn(t('labels.diet'), PICKED);
      await server.answered(BulkUpdateDietaryRestrictionsDocument);
      expect(listed()).toEqual(PICKED);

      await queueDrained();

      expect(listed()).toEqual(PICKED.slice(0, 1));
      expect(toastService.error).toHaveBeenLastCalledWith(
        t('errors.queuedChangeKeptNamed', { name: t('labels.lowFodmap') }),
        undefined,
      );
    });
  });
});

describe('what the person avoids', () => {
  const AVOIDED = t('dietaryProfile.avoidListTitle');
  const PEANUTS = { id: 'peanuts', name: 'Peanuts' };
  const avoided = {
    id: 'r-peanuts',
    item: PEANUTS,
    severity: 'PREFERENCE',
  } as const;

  const openSheet = () => press(t('labels.addNamed', { name: AVOIDED }));

  /** Gives `id`, an allergen's value or a food's id, another reason. */
  const giveReason = (id: string, reason: string) =>
    userEvent
      .setup()
      .press(
        within(screen.getByTestId(profileTestIDs.avoidReason(id))).getByText(
          reason,
        ),
      );

  /** Changes the reason peanuts are avoided for, and saves it. */
  const changeReason = async (reason: string) => {
    await openSheet();
    await giveReason(PEANUTS.id, reason);
    await press(t('labels.done'));
  };

  /** Changes the reason as the server does: on the restriction it holds. */
  const changing = (server = new EdgeServer()) =>
    server.answersFrom(UpdateDietaryRestrictionDocument, ({ input }) => ({
      updateRestriction: {
        __typename: 'UpdateRestrictionPayload',
        dietaryRestriction: {
          id: avoided.id,
          diet: null,
          intolerance: null,
          healthGoal: null,
          religiousDiet: null,
          item: PEANUTS,
          severity: input.severity,
        },
      },
    }));

  const listed = (name = PEANUTS.name) =>
    screen
      .queryAllByRole('button', { name: new RegExp(`^Remove ${name}`) })
      .map(chip => chip.props.accessibilityLabel);

  const PREFERENCE = t('a11y.removeNamed', { name: PEANUTS.name });
  const ALLERGY = t('a11y.removeNamed', {
    name: t('dietaryProfile.avoidAllergy', { name: PEANUTS.name }),
  });

  it('finds an allergen before any food, and saves it as an allergy', async () => {
    const server = await openDietary({
      server: finding({ id: 'paella', name: 'Paella with Seafood' }).holds(
        AddDietaryRestrictionDocument,
      ),
    });

    await openSheet();
    await searchFoods(server, 'seafood');
    const found = JSON.stringify(screen.toJSON());
    expect(found.indexOf('"Seafood"')).toBeLessThan(
      found.indexOf('"Paella with Seafood"'),
    );
    expect(
      screen.queryByRole('button', { name: t('recipes.intolerance.DAIRY') }),
    ).not.toBeOnTheScreen();
    await press(t('recipes.intolerance.SEAFOOD'));
    await press(t('labels.done'));
    await server.receives(AddDietaryRestrictionDocument);

    expect(
      screen.queryByTestId(profileTestIDs.avoidSheet),
    ).not.toBeOnTheScreen();
    expect(listed('Seafood')).toEqual(['Remove Seafood (allergy)']);
    expect(restrictionSaves(server)).toMatchObject([
      [
        {
          newRestriction: {
            restrictionKind: { intolerance: 'SEAFOOD' },
            severity: 'ALLERGY',
          },
        },
      ],
    ]);
  });

  it('is saved in one request, each pick for its own reason, one refused told by name', async () => {
    const server = await openDietary({
      server: finding(PEANUTS).answersFrom(
        BulkUpdateDietaryRestrictionsDocument,
        ({ input }) =>
          restrictionsAnswered(input, ({ newRestriction }) =>
            newRestriction?.restrictionKind.itemId === PEANUTS.id
              ? 'VALIDATION_FAILED'
              : null,
          ),
      ),
    });

    await openSheet();
    await press(t('recipes.intolerance.DAIRY'));
    await giveReason('DAIRY', t('dietaryProfile.avoidSeverity.intolerance'));
    await searchFoods(server, 'peanuts');
    await press(t('dietaryProfile.avoidNamed', { name: PEANUTS.name }));
    await press(t('labels.done'));
    await server.answered(BulkUpdateDietaryRestrictionsDocument);

    expect(restrictionSaves(server)).toMatchObject([
      [
        {
          newRestriction: {
            restrictionKind: { intolerance: 'DAIRY' },
            severity: 'INTOLERANCE',
          },
        },
        {
          newRestriction: {
            restrictionKind: { itemId: PEANUTS.id },
            severity: 'PREFERENCE',
          },
        },
      ],
    ]);
    expect(listed('Dairy')).toEqual(['Remove Dairy (intolerance)']);
    expect(listed()).toEqual([]);
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('dietaryProfile.avoidSaveFailed', { names: PEANUTS.name }),
    );
  });

  it('makes an intolerance an allergy', async () => {
    const server = await openDietary({
      restrictions: [
        { id: 'r-dairy', intolerance: 'DAIRY', severity: 'INTOLERANCE' },
      ],
      server: new EdgeServer().holds(UpdateDietaryRestrictionDocument),
    });

    await openSheet();
    await giveReason('DAIRY', t('dietaryProfile.avoidSeverity.allergy'));
    await press(t('labels.done'));
    await server.receives(UpdateDietaryRestrictionDocument);

    expect(listed('Dairy')).toEqual(['Remove Dairy (allergy)']);
    expect(server.requestsFor(UpdateDietaryRestrictionDocument)).toEqual([
      { input: { id: 'r-dairy', severity: 'ALLERGY' } },
    ]);
  });

  it('is listed once for a new reason, and never taken off', async () => {
    const server = await openDietary({
      restrictions: [avoided],
      server: changing().holds(UpdateDietaryRestrictionDocument),
    });

    await changeReason(t('dietaryProfile.avoidSeverity.allergy'));
    await server.receives(UpdateDietaryRestrictionDocument);
    expect(
      screen.queryByTestId(profileTestIDs.avoidSheet),
    ).not.toBeOnTheScreen();
    expect(listed()).toEqual([ALLERGY]);

    await server.release(UpdateDietaryRestrictionDocument);
    await server.answered(UpdateDietaryRestrictionDocument);

    expect(listed()).toEqual([ALLERGY]);
    expect(server.requestsFor(UpdateDietaryRestrictionDocument)).toEqual([
      { input: { id: avoided.id, severity: 'ALLERGY' } },
    ]);
    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([]);
    expect(server.requestsFor(AddDietaryRestrictionDocument)).toEqual([]);
  });

  describe('while the server is out of reach', () => {
    /** The new reason never arrives the first time; `then` answers its replay. */
    const changedUnreached = async (
      then: (server: EdgeServer) => EdgeServer,
    ) => {
      const server = await openDietary({
        restrictions: [avoided],
        server: then(
          new EdgeServer().fails(
            UpdateDietaryRestrictionDocument,
            new NetworkRequestError('Network request failed'),
            { times: 1 },
          ),
        ),
        queued: true,
      });
      await changeReason(t('dietaryProfile.avoidSeverity.allergy'));
      await server.answered(UpdateDietaryRestrictionDocument);
      return server;
    };

    it('is listed for the new reason, sent once it can be', async () => {
      const server = await changedUnreached(changing);
      expect(listed()).toEqual([ALLERGY]);

      await queueDrained();

      expect(
        server.requestsFor(UpdateDietaryRestrictionDocument),
      ).toMatchObject([
        { input: { severity: 'ALLERGY' } },
        { input: { severity: 'ALLERGY' } },
      ]);
      expect(listed()).toEqual([ALLERGY]);
    });

    it('stays avoided for the old reason when the new one is refused, and is told by name', async () => {
      await changedUnreached(edge =>
        edge.fails(UpdateDietaryRestrictionDocument, aRefusal('FORBIDDEN')),
      );

      await queueDrained();

      expect(listed()).toEqual([PREFERENCE]);
      expect(toastService.error).toHaveBeenLastCalledWith(
        t('errors.queuedChangeKeptNamed', { name: PEANUTS.name }),
        undefined,
      );
    });
  });

  it('takes a milder reason for an allergy only once that is confirmed', async () => {
    const server = await openDietary({
      restrictions: [{ ...avoided, severity: 'ALLERGY' }],
      server: changing(),
    });

    await changeReason(t('dietaryProfile.avoidSeverity.preference'));
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('dietaryProfile.avoidAllergy', { name: PEANUTS.name }),
      t('dietaryProfile.milderReasonConfirm'),
      expect.any(Array),
    );
    expect(screen.getByTestId(profileTestIDs.avoidSheet)).toBeVisible();
    expect(server.requestsFor(UpdateDietaryRestrictionDocument)).toEqual([]);

    await answerAlert(t('labels.save'));
    await server.answered(UpdateDietaryRestrictionDocument);
    expect(listed()).toEqual([PREFERENCE]);
  });

  it('loses an allergy deselected only once that is confirmed', async () => {
    const server = await openDietary({
      restrictions: [
        { id: 'r-dairy', intolerance: 'DAIRY', severity: 'ALLERGY' },
      ],
      server: new EdgeServer().holds(RemoveDietaryRestrictionDocument),
    });

    await openSheet();
    await press(t('recipes.intolerance.DAIRY'));
    await press(t('labels.done'));
    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([]);
    await answerAlert(t('labels.save'));
    await server.receives(RemoveDietaryRestrictionDocument);

    expect(listed('Dairy')).toEqual([]);
    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([
      { input: { id: 'r-dairy', expectedSeverity: 'ALLERGY' } },
    ]);
  });

  it('stays as it is for the same reason, with nothing sent', async () => {
    const server = await openDietary({
      restrictions: [avoided],
      server: changing(),
    });

    await changeReason(t('dietaryProfile.avoidSeverity.preference'));

    expect(listed()).toEqual([PREFERENCE]);
    expect(
      screen.queryByTestId(profileTestIDs.avoidSheet),
    ).not.toBeOnTheScreen();
    expect(server.received).toEqual([]);
  });

  it.each([
    [
      'taken off on another device',
      'NOT_FOUND',
      t('dietaryProfile.reasonLostFood', { name: PEANUTS.name }),
    ],
    [
      'changed on another device',
      'VERSION_CONFLICT',
      t('errors.changedElsewhereLatestShown'),
    ],
    [
      'refused',
      'FORBIDDEN',
      t('dietaryProfile.avoidSaveFailed', { names: PEANUTS.name }),
    ],
  ] as const)(
    'says what became of a new reason for one %s',
    async (_case, code, told) => {
      const server = await openDietary({
        restrictions: [avoided],
        server: new EdgeServer().fails(
          UpdateDietaryRestrictionDocument,
          aRefusal(code),
        ),
      });

      await changeReason(t('dietaryProfile.avoidSeverity.allergy'));
      await server.answered(UpdateDietaryRestrictionDocument);

      expect(alertService.alert).toHaveBeenLastCalledWith(
        t('labels.error'),
        told,
      );
      expect(listed()).toEqual([PREFERENCE]);
    },
  );
});

describe("a food the person doesn't like", () => {
  const MUSHROOMS = { id: 'mushrooms', name: 'Mushrooms' };
  const OLIVES = { id: 'olives', name: 'Olives' };
  const LIST = t('dislikedFoods.title');
  const NOTE = t('dislikedFoods.note', {
    list: t('dietaryProfile.avoidListTitle'),
  });
  const ADD = t('labels.addNamed', { name: LIST });
  const FULL = t('dislikedFoods.full', { max: 100 });

  /** Finds mushrooms and olives, and records what it is sent. */
  const catalog = () =>
    finding(MUSHROOMS, OLIVES).answersFrom(
      UpdateFoodDislikeDocument,
      ({ input }) => ({
        updateFoodDislike: {
          __typename: 'UpdateFoodDislikePayload',
          itemId: input.itemId,
          isDisliked: input.isDisliked,
        },
      }),
    );

  /** Opens the list's sheet and picks `foods`, a search for each, then saves. */
  const pickFoods = async (
    server: EdgeServer,
    foods: readonly { name: string }[],
    searched = 0,
  ) => {
    const list = t('dislikedFoods.title');
    await press(t('labels.addNamed', { name: list }));
    for (const [at, { name }] of foods.entries()) {
      await searchFoods(server, name, searched + at + 1);
      await press(t('dislikedFoods.pickNamed', { name, list }));
    }
    await press(t('labels.done'));
  };

  const chips = (name: string) =>
    screen.queryAllByRole('button', { name: t('a11y.removeNamed', { name }) });

  it.each([
    ['none', []],
    ['one', [OLIVES]],
  ])(
    'reads as not downloaded offline until an update’s new list is read, with %s picked since',
    async (_, disliked) => {
      useStore.setState({ isOnline: false, apiReachable: false });
      await openDietary({
        disliked,
        restrictions: [
          {
            id: 'r-peanut',
            item: { id: 'peanut', name: 'Peanut' },
            severity: 'ALLERGY',
          },
        ],
        dislikesRead: false,
      });

      expect(screen.getByText(t('dataState.offlineBody'))).toBeVisible();
      expect(chips(OLIVES.name)).toHaveLength(disliked.length);
      expect(
        screen.getByRole('button', {
          name: t('a11y.removeNamed', {
            name: t('dietaryProfile.avoidAllergy', { name: 'Peanut' }),
          }),
        }),
      ).toBeVisible();
    },
  );

  it('is found by a search, which offers nothing first and says where an allergy goes', async () => {
    const server = await openDietary({ server: catalog() });

    await press(ADD);

    expect(
      screen.getByText(
        t('dislikedFoods.hint', { list: t('dietaryProfile.avoidListTitle') }),
      ),
    ).toBeVisible();
    expect(
      screen.queryByText(t('dietaryProfile.avoidSuggestionsTitle')),
    ).not.toBeOnTheScreen();
    expect(server.requestsFor(CommonlyAvoidedFoodsDocument)).toEqual([]);
  });

  it('is listed once picked, and stays avoided where it is avoided too', async () => {
    const server = await openDietary({
      restrictions: [{ id: 'r-mushrooms', item: MUSHROOMS }],
      server: catalog().holds(UpdateFoodDislikeDocument),
    });
    expect(chips(MUSHROOMS.name)).toHaveLength(1);

    await pickFoods(server, [MUSHROOMS]);
    await server.receives(UpdateFoodDislikeDocument);
    expect(
      screen.queryByTestId(profileTestIDs.foodSearchInput),
    ).not.toBeOnTheScreen();
    expect(chips(MUSHROOMS.name)).toHaveLength(2);

    await server.release(UpdateFoodDislikeDocument);
    await server.answered(UpdateFoodDislikeDocument);

    expect(chips(MUSHROOMS.name)).toHaveLength(2);
    expect(server.requestsFor(UpdateFoodDislikeDocument)).toEqual([
      { input: { itemId: MUSHROOMS.id, isDisliked: true } },
    ]);
  });

  it('is added with the others picked', async () => {
    const server = await openDietary({ server: catalog() });

    await pickFoods(server, [MUSHROOMS, OLIVES]);
    await server.answered(UpdateFoodDislikeDocument, 2);

    expect(chips(MUSHROOMS.name)).toHaveLength(1);
    expect(chips(OLIVES.name)).toHaveLength(1);
  });

  it('is refused as it is picked where the others picked fill the list', async () => {
    const server = await openDietary({
      disliked: aFullList().slice(1),
      server: catalog(),
    });

    await pickFoods(server, [MUSHROOMS, OLIVES]);
    await server.answered(UpdateFoodDislikeDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(LIST, FULL);
    expect(chips(MUSHROOMS.name)).toHaveLength(1);
    expect(chips(OLIVES.name)).toEqual([]);
  });

  it('is taken off with no connection, once confirmed', async () => {
    useStore.setState({ isOnline: false });
    await openDietary({ disliked: [MUSHROOMS, OLIVES] });

    await press(t('a11y.removeNamed', { name: MUSHROOMS.name }));
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.removeNamed', { name: MUSHROOMS.name }),
      t('dislikedFoods.removeConfirm'),
      expect.any(Array),
    );
    await answerAlert(t('labels.remove'));

    expect(chips(MUSHROOMS.name)).toEqual([]);
    expect(chips(OLIVES.name)).toHaveLength(1);
  });

  it.each([
    ['none', []],
    ['one', [MUSHROOMS]],
  ])('comes with what the list does, with %s on it', async (_, disliked) => {
    await openDietary({ disliked });

    expect(screen.getByText(NOTE)).toBeVisible();
  });

  it('waits for one to be taken off a full list', async () => {
    const server = await openDietary({
      disliked: aFullList(),
      server: catalog(),
    });

    expect(screen.getByText(FULL)).toBeVisible();
    expect(
      screen.getByRole('button', { name: `${ADD}, ${FULL}` }),
    ).toBeDisabled();

    await press(t('a11y.removeNamed', { name: 'Food 0' }));
    await answerAlert(t('labels.remove'));
    await server.answered(UpdateFoodDislikeDocument);

    expect(screen.queryByText(FULL)).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: ADD })).toBeEnabled();
  });

  it("leaves the list when it is refused as full, told in the app's language", async () => {
    const server = await openDietary({
      server: catalog().answers(UpdateFoodDislikeDocument, {
        updateFoodDislike: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'raw server English',
          issues: [{ path: 'itemId' }],
        },
      }),
    });

    await pickFoods(server, [MUSHROOMS]);
    await server.answered(UpdateFoodDislikeDocument);
    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      FULL,
    );
    expect(chips(MUSHROOMS.name)).toEqual([]);

    await inLanguage('es', async () => {
      await pickFoods(server, [MUSHROOMS], 1);
      await server.answered(UpdateFoodDislikeDocument, 2);
      expect(alertService.alert).toHaveBeenLastCalledWith(
        t('labels.error'),
        t('dislikedFoods.full', { max: 100 }),
      );
    });
  });
});

describe('an avoided food moved to the foods not liked', () => {
  const MUSHROOMS = { id: 'mushrooms', name: 'Mushrooms' };
  const avoided = { id: 'r-mushrooms', item: MUSHROOMS } as const;
  const LIST = t('dislikedFoods.title');
  const MOVE = t('dislikedFoods.moveHere', { list: LIST });
  const OFFERED = [
    t('dietary.removeRestrictionConfirm'),
    t('dislikedFoods.moveConfirm'),
  ].join('\n\n');

  /** Takes a food as disliked, then a restriction off. */
  const taking = () =>
    new EdgeServer()
      .answers(UpdateFoodDislikeDocument, {
        updateFoodDislike: {
          __typename: 'UpdateFoodDislikePayload',
          itemId: MUSHROOMS.id,
          isDisliked: true,
        },
      })
      .answers(RemoveDietaryRestrictionDocument, {
        removeRestriction: {
          __typename: 'RemoveRestrictionPayload',
          dietaryRestriction: { id: avoided.id },
        },
      });

  const chip = (name: string) => t('a11y.removeNamed', { name });

  /** What the last question said, and the choices it gave. */
  const asked = () => {
    const [, text, buttons] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    return { text, choices: buttons?.map(button => button.text) };
  };

  it('leaves the one list for the other, once what it changes is said', async () => {
    const server = await openDietary({
      restrictions: [avoided],
      server: taking(),
    });

    await press(chip(MUSHROOMS.name));
    expect(asked()).toEqual({
      text: OFFERED,
      choices: [MOVE, t('labels.remove'), t('labels.cancel')],
    });
    await answerAlert(MOVE);
    await server.answered(RemoveDietaryRestrictionDocument);

    expect(server.requestsFor(UpdateFoodDislikeDocument)).toEqual([
      { input: { itemId: MUSHROOMS.id, isDisliked: true } },
    ]);
    // The one chip left is the other list's: its question says so.
    await press(chip(MUSHROOMS.name));
    expect(asked().text).toBe(t('dislikedFoods.removeConfirm'));
  });

  it('is not offered for an allergy', async () => {
    await openDietary({
      restrictions: [{ ...avoided, severity: 'ALLERGY' }],
    });

    await press(
      chip(t('dietaryProfile.avoidAllergy', { name: MUSHROOMS.name })),
    );

    expect(asked()).toEqual({
      text: t('dietary.removeRestrictionConfirm'),
      choices: [t('labels.remove'), t('labels.cancel')],
    });
  });

  it('stays avoided when it is refused, and says so', async () => {
    const server = await openDietary({
      restrictions: [avoided],
      server: taking().fails(
        UpdateFoodDislikeDocument,
        aRefusal('VALIDATION_FAILED'),
      ),
    });

    await press(chip(MUSHROOMS.name));
    await answerAlert(MOVE);
    await server.answered(UpdateFoodDislikeDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('dislikedFoods.moveFailed', {
        list: t('dietaryProfile.avoidListTitle'),
      }),
    );
    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([]);
    await press(chip(MUSHROOMS.name));
    expect(asked().text).toBe(OFFERED);
  });

  it('stays avoided when the list is full, with nothing sent', async () => {
    const server = await openDietary({
      restrictions: [avoided],
      disliked: aFullList(),
      server: taking(),
    });

    await press(chip(MUSHROOMS.name));
    await answerAlert(MOVE);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      LIST,
      t('dislikedFoods.full', { max: 100 }),
    );
    expect(server.requestsFor(UpdateFoodDislikeDocument)).toEqual([]);
    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([]);
    expect(
      screen.getByRole('button', { name: chip(MUSHROOMS.name) }),
    ).toBeVisible();
  });
});

describe('a diet change', () => {
  const chip = (name: string) =>
    screen.queryByRole('button', { name: t('a11y.removeNamed', { name }) });

  it('puts the new diet in the place of the old one, which stays when it is refused', async () => {
    const server = await openDietary({
      server: new EdgeServer().holds(AddDietaryRestrictionDocument),
    });

    await pickIn(t('labels.diet'), [t('labels.vegan')]);
    await server.receives(AddDietaryRestrictionDocument);

    expect(restrictionSaves(server)).toMatchObject([
      [
        {
          newRestriction: {
            restrictionKind: { diet: 'VEGAN' },
            replaces: { id: 'r-veg', expectedSeverity: 'PREFERENCE' },
          },
        },
      ],
    ]);
    expect(chip(t('labels.vegan'))).toBeOnTheScreen();
    expect(chip(t('labels.vegetarian'))).not.toBeOnTheScreen();

    server.fails(AddDietaryRestrictionDocument, aRefusal('FORBIDDEN'));
    await server.release(AddDietaryRestrictionDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('dietaryProfile.updateDietFailed'),
    );
    expect(chip(t('labels.vegan'))).not.toBeOnTheScreen();
    expect(chip(t('labels.vegetarian'))).toBeOnTheScreen();
  });

  it('keeps one animal-food diet, with an eating style beside it', async () => {
    const server = await openDietary({
      server: new EdgeServer().holds(BulkUpdateDietaryRestrictionsDocument),
    });

    await pickIn(t('labels.diet'), [t('recipes.diet.KETO'), t('labels.vegan')]);
    await server.receives(BulkUpdateDietaryRestrictionsDocument);

    expect(chip(t('recipes.diet.KETO'))).toBeOnTheScreen();
    expect(chip(t('labels.vegan'))).toBeOnTheScreen();
    expect(chip(t('labels.vegetarian'))).not.toBeOnTheScreen();
  });

  it('keeps one of several diets dropped that the server would not remove, and says so', async () => {
    const server = await openDietary({
      restrictions: [
        { id: 'r-veg', diet: 'VEGETARIAN' },
        { id: 'r-keto', diet: 'KETO' },
      ],
      server: new EdgeServer().answersFrom(
        BulkUpdateDietaryRestrictionsDocument,
        ({ input }) =>
          restrictionsAnswered(input, ({ removal }) =>
            removal?.id === 'r-keto' ? 'VERSION_CONFLICT' : null,
          ),
      ),
    });

    await press(t('labels.addNamed', { name: t('labels.diet') }));
    for (const name of [t('labels.vegetarian'), t('recipes.diet.KETO')]) {
      await userEvent
        .setup()
        .press(screen.getByRole('button', { name, selected: true }));
    }
    await press(t('labels.done'));
    await server.answered(BulkUpdateDietaryRestrictionsDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('errors.changedElsewhereLatestShown'),
    );
    expect(chip(t('labels.vegetarian'))).not.toBeOnTheScreen();
    expect(chip(t('recipes.diet.KETO'))).toBeOnTheScreen();
  });

  describe('while another device changes the diets', () => {
    /** The feed brings the diets another device left, the sheet still open. */
    const nowHeld = (...restrictions: RestrictionSeed[]) =>
      act(() => {
        seedDevice(anAccount({ dietaryProfile: PROFILE, restrictions }));
      });
    const openSheet = () =>
      press(t('labels.addNamed', { name: t('labels.diet') }));
    const GLUTEN_FREE: RestrictionSeed = { id: 'r-gf', diet: 'GLUTEN_FREE' };

    it('keeps one it added, with nothing sent for a sheet left as it opened', async () => {
      const server = await openDietary({ restrictions: [] });

      await openSheet();
      nowHeld(GLUTEN_FREE);
      await press(t('labels.done'));

      expect(restrictionSaves(server)).toEqual([]);
      expect(chip(t('recipes.diet.GLUTEN_FREE'))).toBeOnTheScreen();
    });

    it('sends only what was picked beside one it added', async () => {
      const server = await openDietary({
        restrictions: [],
        server: new EdgeServer().holds(AddDietaryRestrictionDocument),
      });

      await openSheet();
      nowHeld(GLUTEN_FREE);
      await press(t('labels.vegan'));
      await press(t('labels.done'));
      await server.receives(AddDietaryRestrictionDocument);

      expect(restrictionSaves(server)).toMatchObject([
        [{ newRestriction: { restrictionKind: { diet: 'VEGAN' } } }],
      ]);
      expect(chip(t('recipes.diet.GLUTEN_FREE'))).toBeOnTheScreen();
    });

    it('puts what was picked in the place of one it added of the same group', async () => {
      const server = await openDietary({
        restrictions: [],
        server: new EdgeServer().holds(AddDietaryRestrictionDocument),
      });

      await openSheet();
      nowHeld({ id: 'r-veg', diet: 'VEGETARIAN' });
      await press(t('labels.vegan'));
      await press(t('labels.done'));
      await server.receives(AddDietaryRestrictionDocument);

      expect(restrictionSaves(server)).toMatchObject([
        [
          {
            newRestriction: {
              restrictionKind: { diet: 'VEGAN' },
              replaces: { id: 'r-veg', expectedSeverity: 'PREFERENCE' },
            },
          },
        ],
      ]);
      expect(chip(t('labels.vegan'))).toBeOnTheScreen();
      expect(chip(t('labels.vegetarian'))).not.toBeOnTheScreen();
    });

    it('takes one off only as the sheet showed it', async () => {
      const server = await openDietary({
        restrictions: [GLUTEN_FREE],
        server: new EdgeServer().fails(
          RemoveDietaryRestrictionDocument,
          aRefusal('VERSION_CONFLICT'),
        ),
      });

      await openSheet();
      nowHeld({ ...GLUTEN_FREE, severity: 'ALLERGY' });
      await userEvent.setup().press(
        screen.getByRole('button', {
          name: t('recipes.diet.GLUTEN_FREE'),
          selected: true,
        }),
      );
      await press(t('labels.done'));
      await server.answered(RemoveDietaryRestrictionDocument);

      expect(restrictionSaves(server)).toEqual([
        [{ removal: { id: 'r-gf', expectedSeverity: 'PREFERENCE' } }],
      ]);
      expect(alertService.alert).toHaveBeenLastCalledWith(
        t('labels.error'),
        t('errors.changedElsewhereLatestShown'),
      );
      expect(chip(t('recipes.diet.GLUTEN_FREE'))).toBeOnTheScreen();
    });
  });

  it('says so when the old diet cannot be removed', async () => {
    const server = await openDietary({
      server: failing(RemoveDietaryRestrictionDocument),
    });

    await press(t('labels.addNamed', { name: t('labels.diet') }));
    await userEvent.setup().press(
      screen.getByRole('button', {
        name: t('labels.vegetarian'),
        selected: true,
      }),
    );
    await press(t('labels.done'));
    await server.answered(RemoveDietaryRestrictionDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('dietary.removeRestrictionFailed'),
    );
  });
});

describe('its settings', () => {
  it('saves a religious diet', async () => {
    const server = await openDietary({ server: savingProfile() });

    await press(t('recipes.religiousDiet.HALAL'));
    await server.receives(UpdateDietaryProfileDocument);

    expect(server.requestsFor(UpdateDietaryProfileDocument)).toMatchObject([
      { input: { religiousDiet: 'HALAL' } },
    ]);
  });

  it('says what each religious diet covers', async () => {
    await openDietary();

    expect(
      screen.getByText(t('dietaryProfile.religiousDietCovers.HALAL')),
    ).toBeVisible();
    expect(
      screen.getByText(t('dietaryProfile.religiousDietCovers.KOSHER')),
    ).toBeVisible();
  });

  it.each([
    [
      'cooking preferences',
      'labels.cookingPreferences',
      'cookingPreferences.cookTimePlaceholder',
      'cookingPreferences.updateFailed',
    ],
    [
      'nutrition goals',
      'macroTargets.title',
      'macroTargets.caloriesPlaceholder',
      'macroTargets.updateFailed',
    ],
  ] as const)(
    'closes the %s editor as it saves, and says when that is refused',
    async (_, name, field, failed) => {
      const server = await openDietary({
        server: savingProfile().holds(UpdateDietaryProfileDocument),
      });
      await press(t('a11y.editNamed', { name: t(name) }));
      fireEvent.changeText(screen.getByPlaceholderText(t(field)), '60');
      await press(t('labels.save'));
      await server.receives(UpdateDietaryProfileDocument);
      expect(screen.queryByPlaceholderText(t(field))).not.toBeOnTheScreen();

      server.fails(UpdateDietaryProfileDocument, new Error('boom'));
      await server.release(UpdateDietaryProfileDocument);

      expect(jest.mocked(alertService.alert).mock.calls).toEqual([
        [t('labels.error'), t(failed)],
      ]);
    },
  );
});
