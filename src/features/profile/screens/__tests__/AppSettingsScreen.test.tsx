import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { useReceiptPhotoConsentStore } from '#features/receipts/store/receiptPhotoConsentStore';
import { profileTestIDs } from '#features/profile/testIDs';
import { AppSettingsScreen } from '../AppSettingsScreen';

jest.mock('#hooks/navigation/useAppNavigation');

/** The screen over an account reading in imperial, prices on, tips off. */
async function openSettings(server = new EdgeServer()) {
  renderOnDevice(<AppSettingsScreen />, {
    seed: [
      anAccount({
        id: 'user-1',
        readsIn: 'IMPERIAL',
        pricesOn: true,
        settings: {
          isTutorialsEnabled: false,
          isStoreModeEnabled: false,
          language: 'en',
        },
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
  useReceiptPhotoConsentStore.setState({ consent: null });
  useStore.setState({
    hapticFeedbackEnabled: true,
    showNavigationLabels: true,
    userConsent: null,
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

  // A row that opens a choice ends in a chevron; one that acts in place, in
  // the glyph of what it does.
  it('shows its pressable rows as pressable', async () => {
    await openSettings();
    const glyphIn = (
      row: ReturnType<typeof screen.getByTestId>,
      name: string,
    ) => within(row).UNSAFE_queryAllByProps({ name }).length > 0;

    const unitRow = screen.getByTestId(profileTestIDs.settingsUnitSystemPicker);
    expect(unitRow).toHaveProp('accessibilityRole', 'button');
    expect(glyphIn(unitRow, 'chevron-forward')).toBe(true);

    const replayRow = screen.getByTestId(profileTestIDs.settingsReplayTips);
    expect(replayRow).toHaveProp('accessibilityRole', 'button');
    expect(glyphIn(replayRow, 'refresh')).toBe(true);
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

    expect(useStore.getState().showNavigationLabels).toBe(false);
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
  ])('saves the switch %s', async (testID, input) => {
    const server = await openSettings(saving());

    flip(testID, true);
    await server.receives(UpdateUserPreferencesDocument);

    expect(sent(server)).toMatchObject(input);
  });

  it('shows the device switches as the device keeps them', async () => {
    useReceiptPhotoConsentStore.setState({ consent: 'granted' });
    useStore.setState({ hapticFeedbackEnabled: false });
    await openSettings();

    expect(shown(profileTestIDs.settingsReceiptPhotosSwitch)).toBe(true);
    expect(shown(profileTestIDs.settingsHapticFeedbackSwitch)).toBe(false);
  });

  it('keeps the device switches on the device', async () => {
    await openSettings();

    flip(profileTestIDs.settingsHapticFeedbackSwitch, false);
    flip(profileTestIDs.settingsNavigationLabelsSwitch, false);
    flip(profileTestIDs.settingsShowShoppingListImagesSwitch, false);
    flip(profileTestIDs.settingsShareUsageDataSwitch, false);
    flip(profileTestIDs.settingsReceiptPhotosSwitch, true);

    const state = useStore.getState();
    expect(state.hapticFeedbackEnabled).toBe(false);
    expect(state.showNavigationLabels).toBe(false);
    expect(state.userConsent).toBe(false);
    expect(Telemetry.updateConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false }),
    );
    expect(useReceiptPhotoConsentStore.getState().consent).toBe('granted');
    expect(shown(profileTestIDs.settingsShowShoppingListImagesSwitch)).toBe(
      false,
    );
  });

  it('reads usage sharing as on before it is chosen', async () => {
    await openSettings();

    expect(shown(profileTestIDs.settingsShareUsageDataSwitch)).toBe(true);
  });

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
    expect(toastService.success).toHaveBeenCalledWith(
      t('settings.resetSuccess'),
    );
  });
});
