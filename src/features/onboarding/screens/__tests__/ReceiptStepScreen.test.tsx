import { act, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { appConfig } from '#config/appConfig';
import { anAccount } from '#/test-utils/builders/account';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { noShoppingLists } from '#/test-utils/builders/shoppingList';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { useStore } from '#store';
import {
  CreatePantryDocument,
  CreatePantryItemDocument,
  DeletePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { GetOnboardingItemsDocument } from '#features/onboarding/hooks/useOnboardingItems.generated';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
  useOnboardingSetupStore,
  type OnboardingSetupStatus,
} from '#features/onboarding/store/onboardingProgressStore';
import { onboardingTestIDs } from '#features/onboarding/testIDs';
import { GetMyPendingInvitesDocument } from '../useOnboardingInvites.generated';
import { onboardingScreens } from '../registration';

const t = translateIn('onboarding');

const USER = {
  id: 'user-1',
  email: 'maya@example.com',
  firstName: 'Maya',
  isEmailVerified: true,
  isOnboarded: false,
};

const MILK = {
  id: 'milk',
  name: 'Milk',
  storageState: 'REFRIGERATED' as const,
  imageUrl: null,
  dietaryAlerts: [],
};

/**
 * Offers milk as a staple, takes each pantry write as queued and answers no
 * invitations; setup's creates are queued too.
 */
const answering = () =>
  new EdgeServer()
    .answers(GetOnboardingItemsDocument, {
      itemsConnection: {
        edges: [{ cursor: 'c0', node: MILK }],
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    })
    .answers(CreatePantryItemDocument, { createPantryItem: null })
    .answers(DeletePantryItemDocument, { deletePantryItem: null })
    .answers(GetMyPendingInvitesDocument, {
      me: { id: 'user-1', pendingHomeInvitesConnection: { edges: [] } },
    })
    .answers(CreateHomeDocument, { createHome: null })
    .answers(CreatePantryDocument, { createPantry: null })
    .answers(CreateShoppingListDocument, { createShoppingList: null });

/** A kitchen setup has made: a home with its pantry, selected. */
const kitchen = (held: readonly PantryItemSeed[] = []): Seed[] => [
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aPantry({ id: 'pantry-1', homeId: 'home-1', selected: true, items: held }),
];

/** The step after the dietary one, over what `seed` holds. */
async function arrive(seed: readonly Seed[] = kitchen(), server = answering()) {
  renderScreenOnDevice(
    onboardingScreens.Receipt,
    { name: 'Receipt' },
    {
      from: { name: 'Dietary' },
      screens: { OnboardingReceiptScan: standIn, OnboardingComplete: standIn },
      seed,
      link: server.link,
    },
  );
  await act(async () => undefined);
  return server;
}

/** The staples are on screen once their read has answered. */
async function arriveWithStaples(
  seed: readonly Seed[] = kitchen(),
  server = answering(),
) {
  await arrive(seed, server);
  await server.answered(GetOnboardingItemsDocument);
  return server;
}

const press = async (
  user: ReturnType<typeof userEvent.setup>,
  label: string,
) => {
  await user.press(screen.getByText(label));
  await act(async () => undefined);
};

const skip = (user: ReturnType<typeof userEvent.setup>) =>
  user.press(
    screen.getByTestId(
      onboardingTestIDs.skipButton(onboardingTestIDs.receiptScreen),
    ),
  );

/** The summary follows, replacing the stack: no step is left behind it. */
const expectSummary = () => {
  expect(screen.getByText('OnboardingComplete')).toBeVisible();
  expect(
    screen.queryByText('Dietary', { includeHiddenElements: true }),
  ).toBeNull();
};

const setupIs = (setup: OnboardingSetupStatus) =>
  useOnboardingSetupStore.setState({ setup });

beforeEach(() => {
  jest.clearAllMocks();
  useOnboardingProgressStore.setState({ ...initialOnboardingProgress });
  setupIs({ kind: 'reading' });
  delete appConfig.features.receipts;
});

afterEach(() => {
  useStore.setState({ apiReachable: true, isOnline: true });
});

describe('ReceiptStepScreen', () => {
  it('offers the scan and the staples on one screen, with nothing added yet', async () => {
    await arriveWithStaples();

    expect(screen.getByText(t('labels.scanReceipt'))).toBeTruthy();
    expect(screen.getByText('Milk')).toBeTruthy();
    expect(screen.getByText(t('onBoarding.staplesAssumedBasics'))).toBeTruthy();
    expect(screen.queryByTestId(onboardingTestIDs.receiptAdded)).toBeNull();
  });

  it('opens the scanner', async () => {
    const user = userEvent.setup();
    await arriveWithStaples();

    await user.press(screen.getByText(t('labels.scanReceipt')));

    expect(screen.getByText('OnboardingReceiptScan')).toBeVisible();
  });

  it('adds the staples picked with a tap, then moves on', async () => {
    const user = userEvent.setup();
    const server = await arriveWithStaples();

    await press(user, 'Milk');
    await press(user, t('onBoarding.addItemSingular', { count: 1 }));
    await server.answered(CreatePantryItemDocument);
    await act(async () => undefined);

    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
      {
        input: expect.objectContaining({
          pantryId: 'pantry-1',
          item: { id: 'milk' },
        }),
      },
    ]);
    expectSummary();
  });

  it('saves a change on a return, then moves on', async () => {
    const user = userEvent.setup();
    const server = await arriveWithStaples(
      kitchen([aPantryItem({ id: 'row-milk', item: { id: 'milk' } })]),
    );

    await press(user, 'Milk');
    await press(user, t('labels.saveChanges'));
    await server.answered(DeletePantryItemDocument);
    await act(async () => undefined);

    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([
      { input: { id: 'row-milk' } },
    ]);
    expectSummary();
  });

  it('continues with nothing picked, adding nothing', async () => {
    const user = userEvent.setup();
    const server = await arriveWithStaples();

    await press(user, t('labels.continue'));

    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
    expectSummary();
  });

  it('says how many a review added, and offers another scan', async () => {
    useOnboardingProgressStore.setState({ receiptItems: 7 });
    await arriveWithStaples();

    expect(
      screen.getByText(t('onBoarding.receiptAdded', { count: 7 })),
    ).toBeTruthy();
    expect(screen.getByText(t('receipts.saved.scanAnother'))).toBeTruthy();
  });

  it('offers staples only without the receipts feature', async () => {
    appConfig.features.receipts = false;
    await arriveWithStaples();

    expect(screen.queryByText(t('labels.scanReceipt'))).toBeNull();
    expect(
      screen.getByText(t('onBoarding.receiptStaplesOnlySubtitle')),
    ).toBeTruthy();
    expect(screen.getByText('Milk')).toBeTruthy();
  });

  it('offers to read the staples again when they failed', async () => {
    const user = userEvent.setup();
    const server = answering().fails(
      GetOnboardingItemsDocument,
      new Error('down'),
      { times: 1 },
    );
    await arriveWithStaples(kitchen(), server);
    expect(screen.queryByText('Milk')).toBeNull();

    await press(user, t('labels.tryAgain'));
    await server.answered(GetOnboardingItemsDocument, 2);
    await act(async () => undefined);

    expect(screen.getByText('Milk')).toBeTruthy();
  });

  it('sends no pick once the connection drops, and only continues', async () => {
    const user = userEvent.setup();
    const server = await arriveWithStaples();

    await press(user, 'Milk');
    await act(async () => {
      useStore.setState({ apiReachable: false, isOnline: false });
    });
    await press(user, t('labels.continue'));

    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
    expectSummary();
  });

  it('says offline that scanning and staples need a connection, and Skip continues', async () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    const user = userEvent.setup();
    await arrive();

    expect(screen.getByText(t('onBoarding.kitchenOffline'))).toBeTruthy();
    expect(screen.queryByText(t('labels.scanReceipt'))).toBeNull();
    expect(screen.queryByText('Milk')).toBeNull();
    await skip(user);

    expectSummary();
  });

  it('skips with nothing added', async () => {
    const user = userEvent.setup();
    const server = await arriveWithStaples();

    await press(user, 'Milk');
    await skip(user);

    expectSummary();
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });

  describe('before setup has made the pantry', () => {
    const NOTHING_YET: Seed[] = [noHomes, noShoppingLists];

    beforeEach(() => {
      useStore.setState({ user: USER });
    });

    afterEach(() => {
      useStore.setState({ user: null, selectedPantryId: null });
    });

    it('waits on setup, offering no scan yet, and can still be skipped', async () => {
      setupIs({ kind: 'running', createMissingHome: true });
      const user = userEvent.setup();
      await arrive(NOTHING_YET);

      expect(
        screen.getByTestId(onboardingTestIDs.receiptSetupRunning),
      ).toBeTruthy();
      expect(screen.queryByText(t('labels.scanReceipt'))).toBeNull();
      await skip(user);

      expectSummary();
    });

    it('shows why setup failed, and tries again from here', async () => {
      setupIs({
        kind: 'failed',
        message: 'The server refused the home.',
        createMissingHome: true,
      });
      const user = userEvent.setup();
      const server = await arrive(NOTHING_YET);

      expect(screen.getByText('The server refused the home.')).toBeTruthy();
      await press(user, t('labels.tryAgain'));
      await server.answered(CreateShoppingListDocument);
      await act(async () => undefined);

      expect(server.requestsFor(CreateHomeDocument)).toHaveLength(1);
      // The retry's outcome is recorded for the step to read.
      expect(useOnboardingSetupStore.getState().setup).toEqual({
        kind: 'done',
      });
    });

    it('asks the server again when the account could not be read', async () => {
      useStore.setState({ apiReachable: false, isOnline: false });
      setupIs({ kind: 'owed' });
      const user = userEvent.setup();
      const server = await arrive([noShoppingLists]);
      await server.answered(GetMyPendingInvitesDocument);

      expect(screen.getByText(t('onBoarding.finishSetupLater'))).toBeTruthy();
      await press(user, t('labels.tryAgain'));
      await server.answered(GetMyPendingInvitesDocument, 2);

      expect(server.requestsFor(GetMyPendingInvitesDocument)).toHaveLength(2);
    });
  });
});
