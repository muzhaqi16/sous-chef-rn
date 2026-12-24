import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import {
  anAccount,
  type DietaryProfileSeed,
} from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { kitTestIDs } from '#components/testIDs';
import { alertService } from '#services/alertService';
import {
  AddDietaryRestrictionDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';
import { DietaryProfileScreen } from '../DietaryProfileScreen';

const t = translateIn('profile');

const PROFILE: DietaryProfileSeed = { id: 'profile-1', cooksFor: 2 };

interface Visit {
  profile?: DietaryProfileSeed;
  /** Whether the device holds the account's row yet. */
  accountHeld?: boolean;
  homes?: string[];
  server?: EdgeServer;
}

/** The screen over a vegetarian's profile; the server answers as `server` does. */
async function openDietary({
  profile = PROFILE,
  accountHeld = true,
  homes = [],
  server = new EdgeServer(),
}: Visit = {}) {
  renderOnDevice(<DietaryProfileScreen />, {
    seed: [
      ...(homes.length > 0
        ? homes.map(name => aHome({ id: `home-${name}`, name }))
        : [noHomes]),
      ...(accountHeld
        ? [
            anAccount({
              dietaryProfile: profile,
              restrictions: [{ id: 'r-veg', diet: 'VEGETARIAN' }],
            }),
          ]
        : []),
    ],
    link: server.link,
  });
  await act(async () => undefined);
  return server;
}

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
  useStore.setState({ user: null });
});

/** The label each section's add or edit button carries, and its sheet's title. */
const SHEETS = [
  [
    t('labels.addNamed', { name: t('labels.diet') }),
    'dietaryProfile.dietSheetTitle',
  ],
  [
    t('labels.addNamed', { name: t('dietaryProfile.constraintsTitle') }),
    'dietaryProfile.constraintsSheetTitle',
  ],
  [
    t('labels.addNamed', { name: t('labels.allergiesIntolerances') }),
    'dietaryProfile.intolerancesSheetTitle',
  ],
  [
    t('labels.addNamed', { name: t('dietaryProfile.goalsTitle') }),
    'dietaryProfile.goalsSheetTitle',
  ],
  [
    t('labels.addNamed', { name: t('dietaryProfile.avoidTitle') }),
    'dietaryProfile.avoidSheetTitle',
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

  it('says it is loading while it has nothing to show', async () => {
    await openDietary({ accountHeld: false });

    expect(screen.getByText(t('dietary.loadingProfile'))).toBeTruthy();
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

    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toMatchObject([
      { input: { id: 'r-veg' } },
    ]);
  });

  it('says so when its removal fails', async () => {
    const server = await openDietary({
      server: failing(RemoveDietaryRestrictionDocument),
    });
    await press(t('a11y.removeNamed', { name: 'Vegetarian' }));

    await answerAlert(t('labels.remove'));
    await server.answered(RemoveDietaryRestrictionDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('dietary.removeRestrictionFailed'),
    );
  });

  it('reads as not added when one of several fails, keeping its sheet open', async () => {
    const server = await openDietary({
      server: failing(AddDietaryRestrictionDocument),
    });

    await pickIn(t('dietaryProfile.constraintsTitle'), [
      t('recipes.diet.GLUTEN_FREE'),
      t('labels.lowFodmap'),
    ]);
    await server.answered(AddDietaryRestrictionDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('dietaryProfile.addConstraintsFailed'),
    );
    expect(
      screen.getByRole('button', { name: t('labels.done') }),
    ).toBeVisible();
  });
});

describe('before the profile is read', () => {
  it('says it is loading', async () => {
    await openDietary({ accountHeld: false });

    expect(screen.getByText(t('dietary.loadingProfile'))).toBeVisible();
  });
});

describe('a diet change', () => {
  it('keeps the old diet when the new one cannot be added, and says so', async () => {
    const server = await openDietary({
      server: failing(AddDietaryRestrictionDocument).holds(
        RemoveDietaryRestrictionDocument,
      ),
    });

    await pickIn(t('labels.diet'), [t('labels.vegan')]);
    await server.answered(AddDietaryRestrictionDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('dietaryProfile.updateDietFailed'),
    );
    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([]);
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

  it.each([
    [
      'cooking preferences',
      'labels.cookingPreferences',
      'cookingPreferences.cookTimePlaceholder',
    ],
    ['macro targets', 'macroTargets.title', 'macroTargets.caloriesPlaceholder'],
  ] as const)('closes the %s editor once saved', async (_, name, field) => {
    const server = await openDietary({ server: savingProfile() });
    await press(t('a11y.editNamed', { name: t(name) }));
    expect(screen.getByPlaceholderText(t(field))).toBeVisible();

    await press(t('labels.save'));
    await server.answered(UpdateDietaryProfileDocument);

    expect(screen.queryByPlaceholderText(t(field))).not.toBeOnTheScreen();
  });
});
