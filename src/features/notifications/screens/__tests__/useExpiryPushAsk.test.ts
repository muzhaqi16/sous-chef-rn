import { createElement } from 'react';
import { act, render } from '@testing-library/react-native';
import notifee from 'react-native-notify-kit';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import type { AlertButton } from '#platform/presenters';
import { useStore } from '#store';
import { UsageConsentPrompt } from '#features/profile/ui/UsageConsentPrompt';
import {
  anAccount,
  type NotificationPreferencesSeed,
} from '#/test-utils/builders/account';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { osNotificationPermission } from '#/test-utils/osNotificationPermission';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { useExpiryPushAsk } from '../useExpiryPushAsk';

const t = translateIn('notifications');

const DAY = 86_400_000;
const inDays = (days: number) =>
  new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

/** The pantry the ask watches, holding `items`. */
const pantryHolding = (...items: Parameters<typeof aPantryItem>[0][]) =>
  aPantry({ id: 'pantry-1', items: items.map(aPantryItem) });

const MILK = { id: 'milk', name: 'Milk', expiresOn: inDays(2) };
const RICE = { id: 'rice', name: 'Rice', expiresOn: null };

/** Mid-onboarding: the account exists but has not finished setting up. */
const onboarding: Seed = {
  land() {
    const { user } = useStore.getState();
    if (user) useStore.setState({ user: { ...user, isOnboarded: false } });
  },
};

/** The person declined the ask earlier. */
const answeredBefore: Seed = {
  land() {
    useStore.getState().answerPushAsk('u1');
  },
};

let buttons: AlertButton[] = [];
const asked = () =>
  jest.mocked(alertService.alert).mock.calls.map(([, message]) => message);

const press = (text: string) =>
  act(() => {
    buttons.find(button => button.text === text)?.onPress?.();
  });

interface Visit {
  pantry?: Seed;
  /** The account's push choice; off unless said. */
  isPushEnabled?: boolean;
  /** Whether the device allows notifications; not yet unless said. */
  allowed?: boolean;
  more?: Seed[];
  nameWanted?: boolean;
  server?: EdgeServer;
}

/** The ask on the Pantry tab, once the OS permission has been read. */
async function openPantry({
  pantry = pantryHolding(MILK),
  isPushEnabled = false,
  allowed = false,
  more = [],
  nameWanted = false,
  server = new EdgeServer(),
}: Visit = {}) {
  osNotificationPermission({ allowed });
  const notifications: NotificationPreferencesSeed = {
    id: 'prefs-1',
    isPushEnabled,
  };
  const view = renderHookOnDevice(
    () =>
      useExpiryPushAsk({ pantryId: 'pantry-1', isFocused: true, nameWanted }),
    {
      seed: [anAccount({ id: 'u1', notifications }), pantry, ...more],
      link: server.link,
    },
  );
  await act(async () => undefined);
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  buttons = [];
  useStore.setState({ pushAskAnswered: {} });
  jest
    .spyOn(alertService, 'alert')
    .mockImplementation((_title, _message, given) => {
      buttons = given ?? [];
    });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useExpiryPushAsk', () => {
  it('asks on Pantry, naming the food that expires first', async () => {
    await openPantry({
      pantry: pantryHolding(
        { id: 'yogurt', name: 'Yogurt', expiresOn: inDays(4) },
        MILK,
      ),
    });

    expect(asked()).toEqual([
      t('notifications.expiryAsk.message', { item: 'Milk' }),
    ]);
  });

  it('asks once dated food arrives, and not before', async () => {
    await openPantry({ pantry: pantryHolding(RICE) });
    expect(asked()).toEqual([]);

    act(() => seedDevice(pantryHolding(RICE, MILK)));

    expect(asked()).toHaveLength(1);
  });

  it('asks once per visit, though sooner food arrives while it shows', async () => {
    await openPantry();

    act(() =>
      seedDevice(
        pantryHolding(
          { id: 'cream', name: 'Cream', expiresOn: inDays(1) },
          MILK,
        ),
      ),
    );

    expect(asked()).toEqual([
      t('notifications.expiryAsk.message', { item: 'Milk' }),
    ]);
  });

  it('asks nothing during onboarding', async () => {
    await openPantry({ more: [onboarding] });

    expect(asked()).toEqual([]);
  });

  it('waits while the app asks about usage data', async () => {
    useStore.setState({ userConsent: null, usageOptInRequired: true });
    render(createElement(UsageConsentPrompt, null, null));
    await openPantry();
    expect(asked()).toEqual([]);

    act(() => {
      useStore.setState({ userConsent: false });
    });

    expect(asked()).toHaveLength(1);
  });

  it('turns push and expiry alerts on when the person agrees', async () => {
    // The ask, shown unasked, notes when it showed on the account first, and
    // the account's writes reach the server in order.
    const server = new EdgeServer()
      .answers(UpdateUserPreferencesDocument, {
        updateSettings: {
          __typename: 'UpdateSettingsPayload',
          userSettings: { __typename: 'UserSettings', id: 'settings-1' },
        },
      })
      .answers(UpdateNotificationPreferencesDocument, {
        updateNotificationPreferences: {
          __typename: 'UpdateNotificationPreferencesPayload',
          notificationPreferences: {
            __typename: 'NotificationPreferences',
            id: 'prefs-1',
            isPushEnabled: true,
            isExpirationNotificationsEnabled: true,
          },
        },
      });
    await openPantry({ server });

    press(t('notifications.expiryAsk.turnOn'));
    await server.answered(UpdateNotificationPreferencesDocument);

    expect(notifee.requestPermission).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(UpdateNotificationPreferencesDocument)).toEqual([
      {
        input: {
          channels: { isPushEnabled: true },
          expiration: { isExpirationNotificationsEnabled: true },
        },
      },
    ]);
    expect(useStore.getState().pushAskAnswered.u1).toBe(true);
  });

  it('asks the OS nothing when the person declines', async () => {
    await openPantry();

    press(t('labels.notNow'));

    expect(notifee.requestPermission).not.toHaveBeenCalled();
    expect(useStore.getState().pushAskAnswered.u1).toBe(true);
  });

  it.each([
    ['allowed and on: no ask', true, true, 0],
    ['allowed by the device but off in the app: asks', true, false, 1],
  ])('%s', async (_, allowed, isPushEnabled, asks) => {
    await openPantry({ allowed, isPushEnabled });

    expect(asked()).toHaveLength(asks);
  });

  it('asks no more once answered, and reads the dated food no more', async () => {
    const { result } = await openPantry({ more: [answeredBefore] });

    expect(asked()).toEqual([]);
    expect(result.current).toBeNull();
  });

  it('reads the dated food for a caller that wants its name, with push on', async () => {
    const { result } = await openPantry({
      allowed: true,
      isPushEnabled: true,
      nameWanted: true,
    });

    expect(result.current).toBe('Milk');
    expect(asked()).toEqual([]);
  });
});
