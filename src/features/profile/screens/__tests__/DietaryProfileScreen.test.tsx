import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import {
  anAccount,
  type DietaryProfileSeed,
} from '#/test-utils/builders/account';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import {
  AddDietaryRestrictionDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';
import { DietaryRestrictionSelector } from '#features/profile/components/DietaryRestrictionSelector';
import { ReligiousDietPicker } from '#features/profile/ui/ReligiousDietPicker';
import { CookingPreferencesSheet } from '#features/profile/components/CookingPreferencesSheet/CookingPreferencesSheet';
import { MacroTargetsSheet } from '#features/profile/components/MacroTargetsSheet/MacroTargetsSheet';
import { DietaryProfileScreen } from '../DietaryProfileScreen';

jest.mock('#hooks/navigation/useAppNavigation');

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

describe('the dietary profile', () => {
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

    act(() => {
      screen.UNSAFE_getByType(DietaryRestrictionSelector).props.onRemove({
        id: 'r-veg',
        label: 'Vegetarian',
      });
    });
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
    act(() => {
      screen.UNSAFE_getByType(DietaryRestrictionSelector).props.onRemove({
        id: 'r-veg',
        label: 'Vegetarian',
      });
    });

    await answerAlert(t('labels.remove'));
    await server.answered(RemoveDietaryRestrictionDocument);

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('dietary.removeRestrictionFailed'),
    );
  });

  it('reads as not added when one of several fails', async () => {
    await openDietary({ server: failing(AddDietaryRestrictionDocument) });

    let added: unknown;
    await act(async () => {
      added = await screen
        .UNSAFE_getByType(DietaryRestrictionSelector)
        .props.onAdd([{ diet: 'GLUTEN_FREE' }], 'ALLERGY');
    });

    expect(added).toBe(false);
  });
});

describe('a diet change', () => {
  it('keeps the old diet when the new one cannot be added, and says so', async () => {
    const server = await openDietary({
      server: failing(AddDietaryRestrictionDocument).holds(
        RemoveDietaryRestrictionDocument,
      ),
    });

    let changed: unknown;
    await act(async () => {
      changed = await screen
        .UNSAFE_getByType(DietaryRestrictionSelector)
        .props.onChangeDiets(['VEGAN'], ['r-veg']);
    });

    expect(changed).toBe(false);
    expect(server.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([]);
  });

  it('says so when the old diet cannot be removed', async () => {
    await openDietary({ server: failing(RemoveDietaryRestrictionDocument) });

    await act(async () => {
      await screen
        .UNSAFE_getByType(DietaryRestrictionSelector)
        .props.onChangeDiets([], ['r-veg']);
    });

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('labels.error'),
      t('dietary.removeRestrictionFailed'),
    );
  });
});

describe('its settings', () => {
  it('saves a religious diet', async () => {
    const server = await openDietary({ server: savingProfile() });

    act(() => {
      screen.UNSAFE_getByType(ReligiousDietPicker).props.onChange('HALAL');
    });
    await server.receives(UpdateDietaryProfileDocument);

    expect(server.requestsFor(UpdateDietaryProfileDocument)).toMatchObject([
      { input: { religiousDiet: 'HALAL' } },
    ]);
  });

  it.each([
    [
      'cooking preferences',
      'labels.cookingPreferences',
      () => screen.UNSAFE_getByType(CookingPreferencesSheet),
    ],
    [
      'macro targets',
      'macroTargets.title',
      () => screen.UNSAFE_getByType(MacroTargetsSheet),
    ],
  ] as const)('closes the %s editor once saved', async (_, name, sheet) => {
    await openDietary({ server: savingProfile() });
    await userEvent
      .setup()
      .press(screen.getByLabelText(t('a11y.editNamed', { name: t(name) })));
    expect(sheet().props.visible).toBe(true);

    await act(async () => {
      await sheet().props.onSave({});
    });

    expect(sheet().props.visible).toBe(false);
  });
});
