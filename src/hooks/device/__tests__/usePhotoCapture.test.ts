import { act, renderHook } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import type { Asset, ImagePickerResponse } from 'react-native-image-picker';
import { check, request, RESULTS } from 'react-native-permissions';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { seedDevice } from '#/test-utils/builders/seed';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { MAX_IMAGE_SIZE, MAX_PROFILE_SIZE } from '#utils/imageValidation';
import { usePhotoCapture } from '../usePhotoCapture';

jest.mock('react-native-image-picker', () => ({
  launchCamera: jest.fn(),
  launchImageLibrary: jest.fn(),
}));

const mockLaunchCamera = jest.mocked(launchCamera);
const mockLaunchLibrary = jest.mocked(launchImageLibrary);
const mockAlert = jest.mocked(alertService.alert);

/** The camera permission as the phone holds it, and as it answers a prompt. */
const cameraPermission = (
  held: (typeof RESULTS)[keyof typeof RESULTS],
  answered = held,
) => {
  jest.mocked(check).mockResolvedValue(held);
  jest.mocked(request).mockResolvedValue(answered);
};

const asset = (name: string, fileSize = 1024): Asset => ({
  uri: `file:///${name}.jpg`,
  fileName: `${name}.jpg`,
  fileSize,
  type: 'image/jpeg',
});

const picked = (...assets: Asset[]): ImagePickerResponse => ({ assets });

const capture = (options?: Parameters<typeof usePhotoCapture>[0]) =>
  renderHook(() => usePhotoCapture(options)).result.current;

beforeEach(() => {
  jest.clearAllMocks();
  cameraPermission(RESULTS.GRANTED);
});

describe('usePhotoCapture', () => {
  it.each<keyof ReturnType<typeof usePhotoCapture>>(['takePhoto', 'pickPhoto'])(
    'offers an account from %s without one, and opens nothing',
    async source => {
      act(() => seedDevice(aDeviceProfile()));

      expect(await capture()[source]()).toEqual([]);

      expect(mockAlert).toHaveBeenCalledWith(
        t('withoutAccount.addingPhotos'),
        t('withoutAccount.neededBody'),
        expect.any(Array),
      );
      expect(mockLaunchCamera).not.toHaveBeenCalled();
      expect(mockLaunchLibrary).not.toHaveBeenCalled();
    },
  );

  describe('takePhoto', () => {
    it('opens the camera once permission is granted', async () => {
      mockLaunchCamera.mockResolvedValue(picked(asset('a')));

      const images = await capture().takePhoto();

      expect(images.map(image => image.fileName)).toEqual(['a.jpg']);
      expect(mockAlert).not.toHaveBeenCalled();
    });

    it('explains a denied camera without offering Settings', async () => {
      cameraPermission(RESULTS.DENIED);

      expect(await capture().takePhoto()).toEqual([]);

      expect(mockLaunchCamera).not.toHaveBeenCalled();
      expect(mockAlert).toHaveBeenCalledTimes(1);
      expect(mockAlert.mock.calls[0]).toHaveLength(2);
    });

    it('offers Settings for a blocked camera', async () => {
      cameraPermission(RESULTS.BLOCKED);

      expect(await capture().takePhoto()).toEqual([]);

      const [, , buttons] = mockAlert.mock.calls[0] ?? [];
      buttons?.[1]?.onPress?.();
      expect(Linking.openURL).toHaveBeenCalledWith('app-settings:');
    });

    it('still opens the camera when the permission request throws', async () => {
      jest.mocked(check).mockRejectedValue(new Error('native'));
      mockLaunchCamera.mockResolvedValue(picked(asset('a')));

      const images = await capture().takePhoto();

      expect(images.map(image => image.fileName)).toEqual(['a.jpg']);
      expect(mockAlert).not.toHaveBeenCalled();
    });

    it('says there is no camera rather than blaming the permission', async () => {
      cameraPermission(RESULTS.UNAVAILABLE);

      expect(await capture().takePhoto()).toEqual([]);

      expect(mockLaunchCamera).not.toHaveBeenCalled();
      expect(mockAlert).toHaveBeenCalledWith('No camera device found');
    });

    it('says there is no camera when the picker reports none', async () => {
      mockLaunchCamera.mockResolvedValue({ errorCode: 'camera_unavailable' });

      expect(await capture().takePhoto()).toEqual([]);

      expect(mockAlert).toHaveBeenCalledWith('No camera device found');
    });
  });

  describe('pickPhoto', () => {
    it('returns nothing when the user cancels', async () => {
      mockLaunchLibrary.mockResolvedValue({ didCancel: true });

      expect(await capture().pickPhoto()).toEqual([]);
      expect(mockAlert).not.toHaveBeenCalled();
    });

    it('keeps one photo and asks for one unless multiple', async () => {
      mockLaunchLibrary.mockResolvedValue(picked(asset('a'), asset('b')));

      const images = await capture().pickPhoto();

      expect(images).toHaveLength(1);
      expect(mockLaunchLibrary).toHaveBeenCalledWith(
        expect.objectContaining({ selectionLimit: 1 }),
      );
    });

    it('alerts and reports a single photo that fails validation', async () => {
      const onInvalid = jest.fn();
      mockLaunchLibrary.mockResolvedValue(
        picked(asset('big', MAX_PROFILE_SIZE + 1)),
      );

      const images = await capture({
        maxBytes: MAX_PROFILE_SIZE,
        onInvalid,
      }).pickPhoto();

      expect(images).toEqual([]);
      expect(onInvalid).toHaveBeenCalledTimes(1);
      expect(mockAlert).toHaveBeenCalledTimes(1);
    });

    it('returns the valid photos of a multiple pick and reports the rest', async () => {
      const onInvalid = jest.fn();
      mockLaunchLibrary.mockResolvedValue(
        picked(asset('a'), asset('big', MAX_IMAGE_SIZE + 1), asset('b')),
      );

      const images = await capture({ multiple: true, onInvalid }).pickPhoto();

      expect(images.map(image => image.fileName)).toEqual(['a.jpg', 'b.jpg']);
      expect(onInvalid).toHaveBeenCalledTimes(1);
      expect(mockAlert).not.toHaveBeenCalled();
      expect(mockLaunchLibrary).toHaveBeenCalledWith(
        expect.objectContaining({ selectionLimit: 0 }),
      );
    });
  });
});
