import { act, screen } from '@testing-library/react-native';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  renderHookOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { useOpenScanner } from '../useOpenScanner';

const addManually = jest.fn();

beforeEach(() => jest.clearAllMocks());

describe('opening the scanner', () => {
  it('opens the camera for an account', () => {
    const { result } = renderHookOnDevice(() => useOpenScanner(addManually), {
      screens: { Barcode: standIn },
    });

    act(() => result.current({ source: 'pantry', pantryId: 'p1' }));

    expect(screen.getByText(/^Barcode/)).toBeVisible();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('says without an account that looking up products needs one, and offers to add by hand', () => {
    const { result } = renderHookOnDevice(() => useOpenScanner(addManually), {
      seed: [aDeviceProfile()],
      screens: { Barcode: standIn },
    });

    act(() => result.current({ source: 'pantry', pantryId: 'p1' }));

    expect(screen.queryByText(/^Barcode/)).toBeNull();
    const [title, , buttons = []] = jest.mocked(alertService.alert).mock
      .calls[0]!;
    expect(title).toBe(t('withoutAccount.lookingUpProducts'));
    expect(buttons.map(({ text }) => text)).toEqual([
      t('labels.notNow'),
      t('labels.addManually'),
      t('withoutAccount.create'),
    ]);

    buttons[1]!.onPress?.();
    expect(addManually).toHaveBeenCalledTimes(1);
  });
});
