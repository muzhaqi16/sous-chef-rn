import React from 'react';
import { View } from 'react-native';
import { act } from '@testing-library/react-native';
import { noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { noShoppingLists } from '#/test-utils/builders/shoppingList';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { useStore } from '#store';
import { CreatePantryDocument } from '#features/pantry/graphql/pantry.generated';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { GetMyPendingInvitesDocument } from '#features/onboarding/screens/useOnboardingInvites.generated';
import { OwedAccountSetup } from '../OwedAccountSetup';

const USER = {
  id: 'user-1',
  email: 'maya@example.com',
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

// It renders nothing, and a renderer needs a tree to hold.
async function mount(seed: readonly Seed[], server = answering()) {
  renderOnDevice(
    <View>
      <OwedAccountSetup />
    </View>,
    { seed, link: server.link },
  );
  await act(async () => undefined);
  return server;
}

const owe = (accountSetupOwed: boolean) =>
  useStore.setState({
    user: USER,
    userPreferences: {
      [USER.id]: { showShoppingListImages: true, accountSetupOwed },
    },
  });

const owed = () =>
  useStore.getState().userPreferences[USER.id]?.accountSetupOwed;

afterEach(() => {
  useStore.setState({
    user: null,
    userPreferences: {},
    apiReachable: true,
    isOnline: true,
  });
});

describe('OwedAccountSetup', () => {
  it('reads and sends nothing while no setup is owed', async () => {
    owe(false);

    const server = await mount(NEW_ACCOUNT);

    expect(server.received).toEqual([]);
  });

  it('waits while the account is unread offline', async () => {
    owe(true);
    useStore.setState({ apiReachable: false, isOnline: false });

    const server = await mount([noShoppingLists]);

    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
    expect(owed()).toBe(true);
  });

  it('waits for the invitations too, which may be the answer', async () => {
    owe(true);

    const server = await mount(
      NEW_ACCOUNT,
      answering().fails(GetMyPendingInvitesDocument, new Error('down')),
    );
    await server.answered(GetMyPendingInvitesDocument);
    await act(async () => undefined);

    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
    expect(owed()).toBe(true);
  });

  it('finishes setup once the server has answered, then owes nothing', async () => {
    owe(true);
    const server = await mount(
      NEW_ACCOUNT,
      answering().holds(GetMyPendingInvitesDocument),
    );
    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);

    await server.release(GetMyPendingInvitesDocument);
    await server.answered(CreateShoppingListDocument);
    await act(async () => undefined);

    expect(server.requestsFor(CreateHomeDocument)).toHaveLength(1);
    expect(owed()).toBe(false);
  });

  it('leaves the home to an invitation the account was sent', async () => {
    owe(true);

    const server = await mount(
      NEW_ACCOUNT,
      answering().answers(GetMyPendingInvitesDocument, invitesOf(1)),
    );
    await server.answered(CreateShoppingListDocument);

    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
  });

  it('stays owed when setup fails, for the next launch', async () => {
    owe(true);

    const server = await mount(
      NEW_ACCOUNT,
      answering().answers(CreateHomeDocument, {
        createHome: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'Home limit reached',
        },
      }),
    );
    await server.answered(CreateHomeDocument);
    await act(async () => undefined);

    expect(owed()).toBe(true);
  });
});
