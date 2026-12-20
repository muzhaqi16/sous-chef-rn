import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { offerAccount } from '../accountOffer';

const alert = jest.mocked(alertService.alert);

/** Presses `label` on the alert on screen. */
function press(label: string): void {
  const [, , buttons = []] = alert.mock.calls.at(-1)!;
  alert.mockClear();
  buttons.find(({ text }) => text === label)!.onPress?.();
}

beforeEach(() => {
  alert.mockClear();
  useStore.getState().setNavigationState('main_app');
});

describe('an offer to create an account', () => {
  it('says the phone’s data isn’t copied there before it opens sign-in', () => {
    offerAccount();
    press(t('withoutAccount.create'));

    expect(alert).toHaveBeenCalledWith(
      t('withoutAccount.leaveTitle'),
      t('withoutAccount.leaveBody'),
      expect.any(Array),
    );
    expect(useStore.getState().navigationState).toBe('main_app');

    press(t('labels.continue'));
    expect(useStore.getState().navigationState).toBe('auth');
  });

  it('leaves the person where they were when they stay without one', () => {
    offerAccount();
    press(t('withoutAccount.create'));
    press(t('withoutAccount.stay'));

    expect(alert).not.toHaveBeenCalled();
    expect(useStore.getState().navigationState).toBe('main_app');
  });
});
