import React from 'react';
import { StackActions } from '@react-navigation/native';
import { act, screen, userEvent } from '@testing-library/react-native';
import { t } from '#i18n';
import { anAccount } from '#/test-utils/builders/account';
import { noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { noShoppingLists } from '#/test-utils/builders/shoppingList';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { CreatePantryDocument } from '#features/pantry/graphql/pantry.generated';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
  useOnboardingSetupStore,
} from '#features/onboarding/store/onboardingProgressStore';
import { routesToResume } from '../useOnboardingNavigation';
import { GetMyPendingInvitesDocument } from '../useOnboardingInvites.generated';
import { OnboardingSetupScreen } from '../OnboardingSetupScreen';

jest.mock('#hooks/navigation/useAppNavigation');

/** A server holding one invitation, queueing every create setup sends. */
const invited = () =>
  new EdgeServer()
    .answers(GetMyPendingInvitesDocument, {
      me: {
        id: 'user-1',
        pendingHomeInvitesConnection: {
          edges: [
            {
              node: {
                id: 'invite-1',
                role: 'ADMIN',
                inviterName: 'Sam',
                home: { id: 'home-9', name: "Sam's home" },
              },
            },
          ],
        },
      },
    })
    .answers(CreateHomeDocument, { createHome: null })
    .answers(CreatePantryDocument, { createPantry: null })
    .answers(CreateShoppingListDocument, { createShoppingList: null });

async function arrive() {
  const server = invited();
  renderOnDevice(<OnboardingSetupScreen />, {
    seed: [anAccount({ id: 'user-1' }), noHomes, noShoppingLists],
    link: server.link,
  });
  await server.answered(GetMyPendingInvitesDocument);
  return server;
}

/** Waits for the stored progress read the move to the questions waits on. */
const movedOn = () => act(() => routesToResume('Household'));

beforeEach(() => {
  jest.clearAllMocks();
  useOnboardingProgressStore.setState({ ...initialOnboardingProgress });
  useOnboardingSetupStore.setState({ setup: { kind: 'reading' } });
});

describe('OnboardingSetupScreen', () => {
  it('shows each pending invitation by its home, sender and role', async () => {
    const server = await arrive();

    expect(screen.getByText("Sam's home")).toBeTruthy();
    expect(screen.getByText('Sam')).toBeTruthy();
    expect(screen.getByText(t('labels.admin'))).toBeTruthy();
    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
  });

  it('creates a home of their own, then goes on to the questions at once', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await user.press(screen.getByTestId(onboardingTestIDs.setupCreateHome));
    await server.receives(CreateHomeDocument);
    await movedOn();

    expect(useAppNavigation().navigation.dispatch).toHaveBeenCalledWith(
      StackActions.replace('Household'),
    );
  });

  it('skips creating a home when the user chooses to', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await user.press(screen.getByTestId(onboardingTestIDs.setupSkipHome));
    await server.receives(CreateShoppingListDocument);
    await movedOn();

    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
    expect(useAppNavigation().navigation.dispatch).toHaveBeenCalledWith(
      StackActions.replace('Household'),
    );
  });
});
