import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { useDisplayStore } from '#store/displayStore';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { RecordConsentDocument } from '#operations/user/user.generated';
import { AccountRowDocument } from '#entities/account/account.generated';
import { ConsentSource } from '#graphql/generated/schemaTypes';
import { profileTestIDs } from '#features/profile/testIDs';
import { AppSettingsScreen } from '../AppSettingsScreen';

const t = translateIn('profile');

type ConsentAnswer = { id: string; isGranted: boolean };

/**
 * The screen over an account reading in imperial, prices on, tips off, and
 * the receipt-photo answer given (none unless stated).
 */
async function openSettings(
  server = new EdgeServer(),
  receiptPhotoConsent: ConsentAnswer | null = null,
  buildFlags: { storeMode?: boolean; budgetAndPrices?: boolean } = {},
) {
  renderOnDevice(<AppSettingsScreen />, {
    buildFlags,
    seed: [
      anAccount({
        id: 'user-1',
        readsIn: 'IMPERIAL',
        pricesOn: true,
        settings: {
          isTutorialsEnabled: false,
          isStoreModeEnabled: false,
          isShoppingListItemImagesEnabled: false,
          locale: 'en',
        },
        receiptPhotoConsent,
      }),
    ],
    link: server.link,
  });
  await act(async () => undefined);
  return server;
}

/** A server that keeps every settings write unanswered, as a slow one would. */
const saving = () => new EdgeServer().holds(UpdateUserPreferencesDocument);

/** What the first settings write sent. */
const sent = (server: EdgeServer) =>
  server.requestsFor(UpdateUserPreferencesDocument)[0]?.input;

/** Presses a switch row to the value given; a press toggles it. */
const flip = (testID: string, value: boolean) => {
  const row = screen.getByTestId(testID);
  if (row.props.accessibilityState?.checked !== value) fireEvent.press(row);
};

/** Whether a switch row reads as on. */
const shown = (testID: string) =>
  screen.getByTestId(testID).props.accessibilityState?.checked;

/** Presses a button of the last alert raised. */
async function answerAlert(text: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  const onPress = buttons?.find(button => button.text === text)?.onPress;
  if (!onPress) throw new Error(`no "${text}" in the last alert`);
  await act(async () => {
    onPress();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  useDisplayStore.setState({
    hapticFeedbackEnabled: true,
    showNavigationLabels: true,
  });
  useStore.setState({
    userConsent: null,
    usageOptInRequired: false,
    isOnline: true,
    apiReachable: true,
  });
});

describe('app settings', () => {
  it('names the unit system chosen, and saves another picked', async () => {
    const server = await openSettings(saving());
    const picker = screen.getByTestId(profileTestIDs.settingsUnitSystemPicker);
    expect(picker.props.accessibilityValue).toEqual({
      text: t('settings.unitImperial'),
    });
    const user = userEvent.setup();

    await user.press(picker);
    await user.press(screen.getByText(t('settings.unitMetric')));
    await server.receives(UpdateUserPreferencesDocument);

    expect(sent(server)).toMatchObject({
      regional: { preferredUnitSystem: 'METRIC' },
    });
  });

  it('offers its pressable rows as buttons', async () => {
    await openSettings();

    expect(
      screen.getByRole('button', { name: t('settings.preferredUnitSystem') }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: t('settings.replayTips') }),
    ).toBeVisible();
  });

  // The row is the switch: a press on its title flips it, and the row reads
  // the state the e2e flows check.
  it('flips a switch pressed on its title', async () => {
    await openSettings();
    const row = screen.getByTestId(
      profileTestIDs.settingsNavigationLabelsSwitch,
    );
    expect(row).toBeChecked();

    fireEvent.press(screen.getByText(t('settings.navigationLabels')));

    expect(row).not.toBeChecked();
  });

  it.each([
    [
      profileTestIDs.settingsShowTutorialsSwitch,
      { ui: { isTutorialsEnabled: true } },
    ],
    [
      profileTestIDs.settingsStoreModeSwitch,
      { shopping: { isStoreModeEnabled: true } },
    ],
    [
      profileTestIDs.settingsShowShoppingListImagesSwitch,
      { shopping: { isShoppingListItemImagesEnabled: true } },
    ],
  ])('saves the switch %s', async (testID, input) => {
    const server = await openSettings(saving());

    flip(testID, true);
    await server.receives(UpdateUserPreferencesDocument);

    expect(sent(server)).toMatchObject(input);
  });

  it.each([
    { storeMode: true, budgetAndPrices: true },
    { storeMode: true, budgetAndPrices: false },
    { storeMode: false, budgetAndPrices: true },
    { storeMode: false, budgetAndPrices: false },
  ])('offers the shopping switches the build offers: %o', async flags => {
    await openSettings(new EdgeServer(), null, flags);

    expect({
      storeMode: !!screen.queryByTestId(profileTestIDs.settingsStoreModeSwitch),
      budgetAndPrices: !!screen.queryByTestId(
        profileTestIDs.settingsBudgetAndPricesSwitch,
      ),
      section: !!screen.queryByText(t('labels.shopping')),
    }).toEqual({ ...flags, section: flags.storeMode || flags.budgetAndPrices });
  });

  it('shows the device switches as the device keeps them', async () => {
    useDisplayStore.setState({ hapticFeedbackEnabled: false });
    await openSettings();

    expect(shown(profileTestIDs.settingsHapticFeedbackSwitch)).toBe(false);
  });

  it('keeps the device switches on the device', async () => {
    await openSettings();

    flip(profileTestIDs.settingsHapticFeedbackSwitch, false);
    flip(profileTestIDs.settingsNavigationLabelsSwitch, false);
    flip(profileTestIDs.settingsShareUsageDataSwitch, false);

    expect(useDisplayStore.getState()).toMatchObject({
      hapticFeedbackEnabled: false,
      showNavigationLabels: false,
    });
    expect(useStore.getState().userConsent).toBe(false);
  });

  describe('receipt photos', () => {
    const SAID_YES: ConsentAnswer = { id: 'consent-phone', isGranted: true };

    /** The API, recording each answer and reading the account back with it. */
    const recording = () => {
      let recorded: ConsentAnswer | null = null;
      return new EdgeServer()
        .answersFrom(RecordConsentDocument, ({ input }) => {
          recorded = { id: input.id, isGranted: input.isGranted };
          return {
            recordConsent: {
              __typename: 'RecordConsentPayload',
              consentRecord: { __typename: 'ConsentRecord', ...recorded },
            },
          };
        })
        .answersFrom(AccountRowDocument, () => ({
          me: {
            __typename: 'User',
            id: 'user-1',
            receiptPhotoReadingConsent: recorded && {
              __typename: 'ConsentRecord',
              ...recorded,
            },
          },
        }));
    };

    it('are not asked about without an account, which reads no receipts', async () => {
      renderOnDevice(<AppSettingsScreen />, {
        seed: [
          anAccount({ id: 'device-1' }),
          aDeviceProfile({ id: 'device-1' }),
        ],
      });
      await act(async () => undefined);

      expect(
        screen.getByTestId(profileTestIDs.settingsShowTutorialsSwitch),
      ).toBeVisible();
      expect(
        screen.queryByTestId(profileTestIDs.settingsReceiptPhotosSwitch),
      ).toBeNull();
    });

    // The answer given on another device, which this one never recorded.
    it("shows the account's answer", async () => {
      await openSettings(new EdgeServer(), SAID_YES);

      expect(shown(profileTestIDs.settingsReceiptPhotosSwitch)).toBe(true);
    });

    it('records a withdrawal for every device, over the answer shown', async () => {
      const server = await openSettings(recording(), SAID_YES);

      flip(profileTestIDs.settingsReceiptPhotosSwitch, false);
      await server.answered(AccountRowDocument);

      expect(server.requestsFor(RecordConsentDocument)).toEqual([
        {
          input: expect.objectContaining({
            isGranted: false,
            source: ConsentSource.Settings,
            replacesConsentId: SAID_YES.id,
          }),
        },
      ]);
      expect(shown(profileTestIDs.settingsReceiptPhotosSwitch)).toBe(false);
    });

    it('springs back and says so when the answer is not recorded', async () => {
      const server = await openSettings(
        new EdgeServer().fails(RecordConsentDocument, new Error('offline')),
        SAID_YES,
      );

      flip(profileTestIDs.settingsReceiptPhotosSwitch, false);
      await server.receives(RecordConsentDocument);
      await act(async () => undefined);

      expect(toastService.error).toHaveBeenCalledWith(
        t('settings.updateFailed'),
      );
      expect(shown(profileTestIDs.settingsReceiptPhotosSwitch)).toBe(true);
    });

    it('takes no answer offline, and says why', async () => {
      useStore.setState({ isOnline: false, apiReachable: null });
      const server = await openSettings(recording(), SAID_YES);
      const row = screen.getByTestId(
        profileTestIDs.settingsReceiptPhotosSwitch,
      );

      fireEvent.press(row);

      expect(row).toBeDisabled();
      expect(screen.getByText(t('errors.notAvailableOffline'))).toBeTruthy();
      expect(server.requestsFor(RecordConsentDocument)).toEqual([]);
    });
  });

  it.each([
    ['off where an opt-in is needed', true, false],
    ['on where none is', false, true],
  ])(
    'reads usage sharing, before it is chosen, as %s',
    async (_case, usageOptInRequired, on) => {
      useStore.setState({ usageOptInRequired });
      await openSettings();
      expect(shown(profileTestIDs.settingsShareUsageDataSwitch)).toBe(on);

      flip(profileTestIDs.settingsShareUsageDataSwitch, !on);

      expect(shown(profileTestIDs.settingsShareUsageDataSwitch)).toBe(!on);
      expect(useStore.getState().userConsent).toBe(!on);
    },
  );

  it('replays the tips, turning them on, and says so', async () => {
    const server = await openSettings(saving());

    await userEvent
      .setup()
      .press(screen.getByTestId(profileTestIDs.settingsReplayTips));
    await server.receives(UpdateUserPreferencesDocument);

    expect(sent(server)).toMatchObject({
      ui: { isTutorialsEnabled: true },
    });
    expect(toastService.success).toHaveBeenCalledWith(
      t('settings.replayTipsDone'),
    );
  });

  it('resets to defaults once confirmed, and says so', async () => {
    const server = await openSettings(
      new EdgeServer().answers(UpdateUserPreferencesDocument, {
        updateSettings: {
          __typename: 'UpdateSettingsPayload',
          userSettings: { __typename: 'UserSettings', id: 'settings-1' },
        },
      }),
    );

    // The reset is the last switch, and has no id of its own.
    const reset = screen.getAllByRole('switch').at(-1);
    if (!reset) throw new Error('no reset switch');
    fireEvent.press(reset);
    await answerAlert(t('settings.resetSection'));
    await server.answered(UpdateUserPreferencesDocument);

    expect(server.requestsFor(UpdateUserPreferencesDocument)).toHaveLength(1);
    expect(sent(server)).toEqual({
      ui: { isTutorialsEnabled: true },
      regional: { preferredUnitSystem: 'SYSTEM' },
      shopping: { isShoppingListItemImagesEnabled: true },
    });
    expect(toastService.success).toHaveBeenCalledWith(
      t('settings.resetSuccess'),
    );
  });
});
