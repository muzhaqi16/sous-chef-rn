import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { Telemetry } from '#services/telemetry';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import {
  ACTIVATION_REACHED,
  RECIPE_OPENED,
} from '#entities/account/domain/tutorialProgress';
import { useNoteActivationStep } from '../useFeatureHint';

const HOUR = 60 * 60 * 1000;

const signedUp = (msAgo: number) =>
  anAccount({
    id: 'user-1',
    createdAt: new Date(Date.now() - msAgo).toISOString(),
  });

const pantryWith = (expiresOn: string | null): Seed[] => [
  aHome({ id: 'H1', pantries: ['P1'] }),
  aPantry({
    id: 'P1',
    homeId: 'H1',
    items: [aPantryItem({ id: 'milk', name: 'Milk', expiresOn })],
  }),
];

const activations = () =>
  jest
    .mocked(Telemetry.trackEvent)
    .mock.calls.filter(([name]) => name === 'activation_reached');

/**
 * The API's side: it keeps the account's keys, applies each write's removals
 * and then its additions, and answers with the account's row holding them.
 */
const keepingKeys = () => {
  const held = new Set<string>();
  return new EdgeServer().answersFrom(
    UpdateUserPreferencesDocument,
    variables => {
      const progress = variables.input.tutorialProgress;
      for (const key of progress.removeTutorialProgressKeys ?? []) {
        held.delete(String(key));
      }
      for (const key of progress.addTutorialProgressKeys ?? []) {
        held.add(String(key));
      }
      const tutorialProgressKeys = [...held];
      return {
        updateSettings: {
          __typename: 'UpdateSettingsPayload',
          userSettings: {
            __typename: 'UserSettings',
            id: 'settings-1',
            tutorialProgressKeys,
            user: {
              __typename: 'User',
              id: 'user-1',
              settings: {
                __typename: 'UserSettings',
                id: 'settings-1',
                tutorialProgressKeys,
              },
            },
          },
        },
      };
    },
  );
};

const renderNote = (seed: Seed[]) => {
  const server = keepingKeys();
  const { result } = renderHookOnDevice(useNoteActivationStep, {
    seed,
    link: server.link,
  });
  return { note: result, server };
};

/** The account's tutorial writes as the server received them. */
const adding = (...keys: string[]) => ({
  input: { tutorialProgress: { addTutorialProgressKeys: keys } },
});

beforeEach(() => jest.mocked(Telemetry.trackEvent).mockClear());

describe('useNoteActivationStep', () => {
  it('sends activation once: dated food held and a recipe opened within three days', async () => {
    const { note, server } = renderNote([
      signedUp(HOUR),
      ...pantryWith('2026-12-20'),
    ]);

    await act(async () => note.current('recipeOpened'));
    await act(async () => note.current('recipeOpened'));
    await act(async () => note.current('datedFood'));

    expect(activations()).toHaveLength(1);
    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      adding(RECIPE_OPENED, ACTIVATION_REACHED),
    ]);
  });

  it('keeps an opened recipe on the account until dated food comes', async () => {
    const { note, server } = renderNote([signedUp(HOUR), ...pantryWith(null)]);

    await act(async () => note.current('recipeOpened'));
    expect(activations()).toHaveLength(0);
    await act(async () => note.current('datedFood'));

    expect(activations()).toHaveLength(1);
    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      adding(RECIPE_OPENED),
      adding(ACTIVATION_REACHED),
    ]);
  });

  it('sends no activation for first steps taken after three days', async () => {
    const { note } = renderNote([
      signedUp(5 * 24 * HOUR),
      ...pantryWith('2026-12-20'),
    ]);

    await act(async () => note.current('recipeOpened'));
    await act(async () => note.current('datedFood'));

    expect(activations()).toHaveLength(0);
  });
});
