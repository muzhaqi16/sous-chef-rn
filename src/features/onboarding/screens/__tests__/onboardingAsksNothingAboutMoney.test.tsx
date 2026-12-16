import { act, screen, userEvent } from '@testing-library/react-native';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry } from '#/test-utils/builders/pantry';
import {
  barTitle,
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aUsualStore, type UsualStoreSeed } from '#/test-utils/builders/store';
import {
  CompleteOnboardingDocument,
  UpdateUserPreferencesDocument,
} from '#operations/auth/user.generated';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { GetOnboardingItemsDocument } from '#features/onboarding/hooks/useOnboardingItems.generated';
import { GetMyPendingInvitesDocument } from '#features/onboarding/screens/useOnboardingInvites.generated';
import { onboardingScreens } from '../registration';

jest.mock('#hooks/performance/useScreenTransition');
jest.mock('#services/device/deviceRegistration', () => ({
  registerDeviceInBackground: jest.fn(),
}));

/** Offers milk as a staple, holds no invitations and completes onboarding. */
const answering = () =>
  new EdgeServer()
    .answers(GetOnboardingItemsDocument, {
      itemsConnection: {
        edges: [
          {
            cursor: 'c0',
            node: {
              id: 'milk',
              name: 'Milk',
              storageState: 'REFRIGERATED',
              imageUrl: null,
              dietaryAlerts: [],
            },
          },
        ],
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    })
    .answers(GetMyPendingInvitesDocument, {
      me: { id: 'user-1', pendingHomeInvitesConnection: { edges: [] } },
    })
    .answers(CompleteOnboardingDocument, {
      completeOnboarding: {
        __typename: 'CompleteOnboardingPayload',
        user: { __typename: 'User', id: 'user-1', isOnboarded: true },
      },
    });

// A receipt's store, and one picked from the store card.
const STORES: readonly UsualStoreSeed[] = [
  {
    store: { id: 's-ge', name: 'Giant Eagle' },
    addedVia: 'RECEIPT',
    lastUsedAt: '2026-11-01T12:00:00.000Z',
  },
  { store: { id: 's-aldi', name: 'ALDI' }, addedVia: 'PICKED' },
];

/** A new account's kitchen, as setup leaves it, with its usual stores. */
const kitchen = (stores: readonly UsualStoreSeed[] = []): Seed[] => [
  anAccount({ dietaryProfile: { id: 'dp-1' } }),
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aPantry({ id: 'pantry-1', homeId: 'home-1', selected: true }),
  ...stores.map(aUsualStore),
];

const MONEY = /price|budget|estimat|cost|spend/i;

function expectNoMoney() {
  expect(screen.queryAllByText(MONEY)).toEqual([]);
  expect(screen.queryAllByLabelText(MONEY)).toEqual([]);
}

/** Onboarding's step `name`, over the kitchen with `stores`. */
const openStep = (
  name: 'Household' | 'Dietary' | 'Receipt' | 'OnboardingComplete',
  {
    stores = [],
    server = answering(),
  }: {
    stores?: readonly UsualStoreSeed[];
    server?: EdgeServer;
  } = {},
) =>
  renderScreenOnDevice(
    onboardingScreens[name],
    { name },
    { seed: kitchen(stores), link: server.link },
  );

async function finishing(stores: readonly UsualStoreSeed[]) {
  const server = answering();
  openStep('OnboardingComplete', { stores, server });
  await act(async () => undefined);
  return server;
}

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'new@example.com',
      isEmailVerified: true,
      isOnboarded: false,
    },
  });
  jest.spyOn(alertService, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  useStore.setState({ user: null });
});

describe('Onboarding asks nothing about money and needs no store', () => {
  it('asks nothing about money on the household step', async () => {
    openStep('Household');
    await act(async () => undefined);

    expect(screen.getByText(t('onBoarding.householdTitle'))).toBeTruthy();
    expectNoMoney();
  });

  it('asks nothing about money on the dietary step', async () => {
    openStep('Dietary');
    await act(async () => undefined);

    expect(barTitle()).toBe(t('onBoarding.dietaryTitle'));
    expectNoMoney();
  });

  it('asks nothing about money on the receipt step, its staples shown', async () => {
    const server = answering();
    openStep('Receipt', { server });
    await server.answered(GetOnboardingItemsDocument);

    expect(barTitle()).toBe(t('onBoarding.receiptTitle'));
    expect(screen.getByText('Milk')).toBeTruthy();
    expectNoMoney();
  });

  it.each([
    ['without stores', [], () => t('onBoarding.addStores')],
    [
      'with stores added',
      STORES,
      () => t('onBoarding.yourStores', { names: 'Giant Eagle, ALDI' }),
    ],
  ] as const)(
    'shows no price, budget or estimate %s',
    async (_case, stores, settled) => {
      await finishing(stores);

      expect(screen.getByText(settled())).toBeTruthy();
      expectNoMoney();
    },
  );

  it('finishes with stores added, sending no shopping or notification settings', async () => {
    const user = userEvent.setup();
    const server = await finishing(STORES);

    await user.press(screen.getByText(t('labels.getStarted')));
    await server.answered(CompleteOnboardingDocument);

    expect(server.requestsFor(CompleteOnboardingDocument)).toHaveLength(1);
    expect(server.requestsFor(UpdateNotificationPreferencesDocument)).toEqual(
      [],
    );
    expect(
      server.requestsFor(UpdateUserPreferencesDocument),
    ).not.toContainEqual({
      input: expect.objectContaining({ shopping: expect.anything() }),
    });
  });
});
