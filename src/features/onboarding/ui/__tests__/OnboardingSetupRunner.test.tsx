import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, screen } from '@testing-library/react-native';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aShoppingList,
  noShoppingLists,
} from '#/test-utils/builders/shoppingList';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { useStore } from '#store';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { GetMyPendingInvitesDocument } from '#features/onboarding/screens/useOnboardingInvites.generated';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
  useOnboardingSetupStore,
} from '#features/onboarding/store/onboardingProgressStore';
import { routesToResume } from '#features/onboarding/screens/useOnboardingNavigation';
import { OnboardingSetupRunner } from '../OnboardingSetupRunner';

const USER = {
  id: 'user-1',
  email: 'maya@example.com',
  firstName: 'Maya',
  isEmailVerified: true,
  isOnboarded: false,
};

const invitesOf = (count: number) => ({
  me: {
    id: USER.id,
    pendingHomeInvitesConnection: {
      edges: Array.from({ length: count }, (_, index) => ({
        node: { id: `invite-${index + 1}` },
      })),
    },
  },
});

/** No invitations; each local-first create is queued, with no payload. */
const answering = () =>
  new EdgeServer()
    .answers(GetMyPendingInvitesDocument, invitesOf(0))
    .answers(CreateHomeDocument, { createHome: null })
    .answers(CreatePantryDocument, { createPantry: null })
    .answers(CreateShoppingListDocument, { createShoppingList: null });

const NEW_ACCOUNT: readonly Seed[] = [noHomes, noShoppingLists];
const SET_UP: readonly Seed[] = [
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aShoppingList({ id: 'list-1', isDefault: true }),
];

/** Onboarding's stack as the app lays it out, the runner beside its steps. */
const Onboarding = createNativeStackNavigator({
  initialRouteName: 'Household',
  layout: ({ children, navigation }) => (
    <>
      <OnboardingSetupRunner navigation={navigation} />
      {children}
    </>
  ),
  screens: { OnboardingSetup: standIn, Household: standIn, Dietary: standIn },
});

function runner(seed: readonly Seed[], server = answering()) {
  const view = renderScreenOnDevice(
    Onboarding,
    { name: 'Onboarding' },
    { seed, link: server.link },
  );
  return { ...view, server };
}

/** Whether `step` is in the stack at all, shown or behind. */
const held = (step: string) =>
  screen.queryByText(step, { includeHiddenElements: true });

const status = () => useOnboardingSetupStore.getState().setup;

/**
 * Resolves once the runner has decided and any setup it started has ended,
 * and the stored progress read it started first has landed.
 */
const decided = () =>
  act(async () => {
    await new Promise<void>(resolve => {
      const done = () => !['reading', 'running'].includes(status().kind);
      if (done()) {
        resolve();
        return;
      }
      const stop = useOnboardingSetupStore.subscribe(() => {
        if (!done()) return;
        stop();
        resolve();
      });
    });
    await routesToResume('Household');
  });

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: USER,
    selectedHomeId: null,
    selectedPantryId: null,
    selectedShoppingListId: null,
  });
  useOnboardingProgressStore.setState({ ...initialOnboardingProgress });
  useOnboardingSetupStore.setState({ setup: { kind: 'reading' } });
});

afterEach(() => {
  useStore.setState({
    user: null,
    userPreferences: {},
    apiReachable: true,
    isOnline: true,
  });
});

describe('OnboardingSetupRunner', () => {
  it('sets up a new account by itself, with no screen before the first question', async () => {
    const { server } = runner(NEW_ACCOUNT);
    await decided();

    expect(server.requestsFor(CreateHomeDocument)).toHaveLength(1);
    expect(server.requestsFor(CreatePantryDocument)).toHaveLength(1);
    expect(server.requestsFor(CreateShoppingListDocument)).toHaveLength(1);
    expect(status()).toEqual({ kind: 'done' });
    expect(screen.getByText('Household')).toBeVisible();
    expect(held('OnboardingSetup')).toBeNull();
  });

  it('says setup is running while it is', async () => {
    const server = answering().holds(CreateHomeDocument);
    runner(NEW_ACCOUNT, server);
    await server.receives(CreateHomeDocument);

    expect(status()).toEqual({ kind: 'running', createMissingHome: true });

    await server.release(CreateHomeDocument);
    await decided();
  });

  it('waits until the account has been read, then runs once', async () => {
    const server = answering().holds(GetMyPendingInvitesDocument);
    const { rerender } = runner(NEW_ACCOUNT, server);
    await server.receives(GetMyPendingInvitesDocument);

    expect(status()).toEqual({ kind: 'reading' });
    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);

    await server.release(GetMyPendingInvitesDocument);
    await decided();
    rerender(<></>);
    await act(async () => undefined);

    expect(server.requestsFor(CreateHomeDocument)).toHaveLength(1);
  });

  it('records a refusal for the kitchen step to show', async () => {
    runner(
      NEW_ACCOUNT,
      answering().answers(CreateHomeDocument, {
        createHome: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'Home limit reached',
        },
      }),
    );
    await decided();

    expect(status()).toEqual({
      kind: 'failed',
      message: expect.stringMatching(/\S/),
      createMissingHome: true,
    });
  });

  describe('invitations', () => {
    it('opens the invitations before creating a home', async () => {
      const { server } = runner(
        NEW_ACCOUNT,
        answering().answers(GetMyPendingInvitesDocument, invitesOf(1)),
      );
      await decided();

      expect(screen.getByText('OnboardingSetup')).toBeVisible();
      expect(held('Household')).toBeNull();
      expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
      expect(status()).toEqual({ kind: 'invited' });
    });

    it('does not offer them to an account that already has a home', async () => {
      runner(
        SET_UP,
        answering().answers(GetMyPendingInvitesDocument, invitesOf(1)),
      );
      await decided();

      expect(held('OnboardingSetup')).toBeNull();
      expect(status()).toEqual({ kind: 'done' });
    });

    it('needs none read once the account has a home', async () => {
      runner(
        SET_UP,
        answering().fails(GetMyPendingInvitesDocument, new Error('down')),
      );
      await decided();

      expect(status()).toEqual({ kind: 'done' });
    });
  });

  describe('an account it could not read', () => {
    const owed = () =>
      useStore.getState().userPreferences[USER.id]?.accountSetupOwed;

    it('creates nothing and leaves the setup owed', async () => {
      useStore.setState({ apiReachable: false, isOnline: false });
      const { server } = runner([noShoppingLists]);
      await decided();

      expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
      expect(owed()).toBe(true);
      expect(status()).toEqual({ kind: 'owed' });
    });

    it('will not make a home over invitations it could not read', async () => {
      const { server } = runner(
        NEW_ACCOUNT,
        answering().fails(GetMyPendingInvitesDocument, new Error('down')),
      );
      await decided();

      expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
      expect(owed()).toBe(true);
    });
  });

  it('reopens at the furthest question reached, the ones before it behind it', async () => {
    useOnboardingProgressStore.setState({ reachedStep: 'Dietary' });
    runner(NEW_ACCOUNT);
    await decided();

    expect(screen.getByText('Dietary')).toBeVisible();
    expect(held('Household')).not.toBeVisible();
  });
});
