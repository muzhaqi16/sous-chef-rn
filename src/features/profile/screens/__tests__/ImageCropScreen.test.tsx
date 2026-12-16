'use no memo';

import {
  act,
  fireEvent,
  userEvent,
  screen,
} from '@testing-library/react-native';
import {
  barTitle,
  renderScreenOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { Image } from 'react-native';
import ImageEditor from '@react-native-community/image-editor';
import { kitTestIDs } from '#components/testIDs';
import { profileTestIDs } from '#features/profile/testIDs';
import { useStore } from '#store';
import { ImageCropScreen } from '../ImageCropScreen';

jest.mock('#components/atoms/Icon', () => ({
  Icon: () => null,
}));

jest.mock('#utils/imageValidation', () => ({
  MAX_PROFILE_SIZE: 5 * 1024 * 1024,
}));

jest.mock('@react-native-community/image-editor', () => ({
  __esModule: true,
  default: { cropImage: jest.fn().mockResolvedValue({ uri: 'cropped-uri' }) },
}));

jest.mock('#services/errorService');

jest
  .spyOn(Image, 'getSize')
  .mockImplementation(
    (_uri: string, success: (width: number, height: number) => void) => {
      success(800, 600);
    },
  );

/** The crop screen over a picked photo, as the upload screen opens it. */
const openCrop = () =>
  renderScreenOnDevice(
    ImageCropScreen,
    {
      name: 'ImageCrop',
      params: {
        imageFile: {
          uri: 'file://test-image.jpg',
          fileName: 'test.jpg',
          fileSize: 500000,
          type: 'image/jpeg',
        },
      },
    },
    { from: { name: 'ProfilePhotoUpload' } },
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ImageCropScreen', () => {
  it('shows loading instructions initially', () => {
    openCrop();
    expect(screen.getByText('Loading image...')).toBeTruthy();
  });

  it('is titled, and draws its crop button', () => {
    openCrop();
    expect(barTitle()).toBe('Crop Photo');
    expect(screen.getByText('Crop Photo')).toBeTruthy();
  });

  it('closes rather than goes back, being presented from the bottom', async () => {
    const user = userEvent.setup();
    openCrop();
    expect(screen.queryByTestId(kitTestIDs.headerBackButton)).toBeNull();
    await user.press(screen.getByTestId(kitTestIDs.headerCloseButton));
    expect(screen.getByText(standInText('ProfilePhotoUpload'))).toBeVisible();
  });

  it('leaves the cropped photo for the upload screen, then goes back', async () => {
    const user = userEvent.setup();
    openCrop();
    fireEvent(screen.getByTestId(profileTestIDs.cropSourceImage), 'load');

    const cropButton = screen.getAllByText('Crop Photo').at(-1);
    if (!cropButton) throw new Error('no crop button');
    await user.press(cropButton);
    const crop = jest.mocked(ImageEditor.cropImage).mock.results.at(-1);
    await act(async () => {
      await crop?.value;
    });
    expect(screen.getByText(standInText('ProfilePhotoUpload'))).toBeVisible();

    expect(useStore.getState().takePendingCroppedImage()).toEqual(
      expect.objectContaining({
        uri: 'cropped-uri',
        fileName: 'cropped_test.jpg',
        type: 'image/jpeg',
      }),
    );
  });
});
