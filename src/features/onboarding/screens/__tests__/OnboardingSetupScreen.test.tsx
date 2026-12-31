import { act, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { anAccount } from '#/test-utils/builders/account';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { noShoppingLists } from '#/test-utils/builders/shoppingList';
import {
  AcceptHomeInviteDocument,
  CreateHomeDocument,
} from '#operations/home/home.generated';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
  useOnboardingSetupStore,
} from '#features/onboarding/store/onboardingProgressStore';
import { routesToResume } from '#features/onboarding/hooks/useOnboardingStepContext';
import { GetMyPendingInvitesDocument } from '#features/onboarding/hooks/useOnboardingInvites.generated';
import { onboardingScreens } from '../registration';

const t = translateIn('onboarding');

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

async function arrive(server = invited()) {
  renderScreenOnDevice(
    onboardingScreens.OnboardingSetup,
    { name: 'OnboardingSetup' },
    {
      screens: { Household: standIn },
      seed: [anAccount({ id: 'user-1' }), noHomes, noShoppingLists],
      link: server.link,
    },
  );
  await server.answered(GetMyPendingInvitesDocument);
  return server;
}

/** Waits for the stored progress read the move to the questions waits on. */
const movedOn = () => act(() => routesToResume('Household'));

/** The first question shows in setup's place: nothing is left to go back to. */
const expectQuestions = () => {
  expect(screen.getByText('Household')).toBeVisible();
  expect(
    screen.queryByTestId(onboardingTestIDs.setupCreateHome, {
      includeHiddenElements: true,
    }),
  ).toBeNull();
};

beforeEach(() => {
  jest.clearAllMocks();
  useOnboardingProgressStore.setState({ ...initialOnboardingProgress });
  useOnboardingSetupStore.setState({ setup: { kind: 'reading' } });
  useStore.setState({ selectedHomeId: null, selectedPantryId: null });
});

describe('OnboardingSetupScreen', () => {
  it('shows each pending invitation by its home, sender and role', async () => {
    const server = await arrive();

    expect(screen.getByText("Sam's home")).toBeTruthy();
    expect(screen.getByText('Sam')).toBeTruthy();
    expect(screen.getByText(t('labels.admin'))).toBeTruthy();
    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
  });

  it('joins the home of an accepted invitation, then goes on with nothing created', async () => {
    const user = userEvent.setup();
    const server = await arrive(
      invited().answersFrom(AcceptHomeInviteDocument, () => {
        // The device holds the home it joined, as once the feed has read it in.
        seedDevice(aHome({ id: 'home-9', pantries: ['pantry-9'] }));
        return {
          acceptHomeInvite: {
            __typename: 'AcceptHomeInvitePayload',
            membership: { home: { id: 'home-9' } },
          },
        };
      }),
    );

    await user.press(
      screen.getByTestId(onboardingTestIDs.setupAcceptInvite('invite-1')),
    );
    await server.answered(AcceptHomeInviteDocument);
    await movedOn();

    expect(server.requestsFor(AcceptHomeInviteDocument)).toEqual([
      { input: { id: 'invite-1' } },
    ]);
    expect(useStore.getState()).toMatchObject({
      selectedHomeId: 'home-9',
      selectedPantryId: 'pantry-9',
    });
    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
    expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
    expectQuestions();
  });

  it('says an invitation revoked meanwhile is gone, and leaves the other choices', async () => {
    const user = userEvent.setup();
    const server = await arrive(
      invited().answers(AcceptHomeInviteDocument, {
        acceptHomeInvite: { __typename: 'ConflictError', code: 'CONFLICT' },
      }),
    );

    await user.press(
      screen.getByTestId(onboardingTestIDs.setupAcceptInvite('invite-1')),
    );
    await server.answered(AcceptHomeInviteDocument);

    expect(alertService.alert).toHaveBeenCalledWith(
      expect.any(String),
      t('errors.invitationUnavailable'),
    );
    // What is still pending is the server's to say.
    await server.receives(GetMyPendingInvitesDocument, 2);
    expect(screen.getByTestId(onboardingTestIDs.setupCreateHome)).toBeEnabled();
  });

  it('creates a home of their own, then goes on to the questions at once', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await user.press(screen.getByTestId(onboardingTestIDs.setupCreateHome));
    await server.receives(CreateHomeDocument);
    await movedOn();

    expectQuestions();
  });

  it('skips creating a home when the user chooses to', async () => {
    const user = userEvent.setup();
    const server = await arrive();

    await user.press(screen.getByTestId(onboardingTestIDs.setupSkipHome));
    await server.receives(CreateShoppingListDocument);
    await movedOn();

    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
    expectQuestions();
  });
});
