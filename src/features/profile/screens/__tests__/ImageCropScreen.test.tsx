'use no memo';

import {
  act,
  fireEvent,
  userEvent,
  screen,
} from '@testing-library/react-native';
import {
  renderScreenOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { windowIs } from '#/test-utils/deviceWindow';
import { Image } from 'react-native';
import { createNativeStackScreen } from '@react-navigation/native-stack';
import ImageEditor from '@react-native-community/image-editor';
import { kitTestIDs } from '#components/testIDs';
import { profileTestIDs } from '#features/profile/testIDs';
import { useStore } from '#store';
import { ImageCropScreen } from '../ImageCropScreen';
import { profileScreens } from '../registration';

jest.mock('@react-native-community/image-editor', () => ({
  __esModule: true,
  default: { cropImage: jest.fn().mockResolvedValue({ uri: 'cropped-uri' }) },
}));

jest
  .spyOn(Image, 'getSize')
  .mockImplementation(
    (_uri: string, success: (width: number, height: number) => void) => {
      success(800, 600);
    },
  );

/**
 * The crop screen over a picked photo, as the upload screen opens it: its
 * registration's presentation decides whether the platform shows its bar.
 */
const openCrop = () =>
  renderScreenOnDevice(
    createNativeStackScreen({
      ...profileScreens.ImageCrop,
      screen: ImageCropScreen,
    }),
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

/** Presses the crop button, under the title of the same name. */
const pressCrop = async () => {
  const cropButton = screen.getAllByText('Crop photo').at(-1);
  if (!cropButton) throw new Error('no crop button');
  await userEvent.setup().press(cropButton);
  const crop = jest.mocked(ImageEditor.cropImage).mock.results.at(-1);
  await act(async () => {
    await crop?.value;
  });
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ImageCropScreen', () => {
  it('shows loading instructions initially', () => {
    openCrop();
    expect(screen.getByText('Loading image...')).toBeTruthy();
  });

  it('draws its crop button', () => {
    openCrop();
    expect(screen.getByText('Crop photo')).toBeTruthy();
  });

  it('closes rather than goes back, being presented from the bottom', async () => {
    const user = userEvent.setup();
    openCrop();
    expect(screen.queryByTestId(kitTestIDs.headerBackButton)).toBeNull();
    await user.press(screen.getByTestId(kitTestIDs.headerCloseButton));
    expect(screen.getByText(standInText('ProfilePhotoUpload'))).toBeVisible();
  });

  it('leaves the cropped photo for the upload screen, then goes back', async () => {
    openCrop();
    fireEvent(screen.getByTestId(profileTestIDs.cropSourceImage), 'load');

    await pressCrop();
    expect(screen.getByText(standInText('ProfilePhotoUpload'))).toBeVisible();

    expect(useStore.getState().takePendingCroppedImage()).toEqual(
      expect.objectContaining({
        uri: 'cropped-uri',
        fileName: 'cropped_test.jpg',
        type: 'image/jpeg',
      }),
    );
  });

  // The photo is 800 × 600, and its circle five sixths of the short side.
  it('crops the middle of a photo left where it opened, at the size its window draws', async () => {
    openCrop();
    fireEvent(screen.getByTestId(profileTestIDs.cropSourceImage), 'load');
    windowIs({ width: 320, height: 568 });

    await pressCrop();

    expect(ImageEditor.cropImage).toHaveBeenCalledWith(
      'file://test-image.jpg',
      expect.objectContaining({
        offset: { x: 150, y: 50 },
        size: { width: 499, height: 499 },
        displaySize: { width: 256, height: 256 },
      }),
    );
  });
});
