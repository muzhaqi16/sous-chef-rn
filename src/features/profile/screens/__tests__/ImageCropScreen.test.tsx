'use no memo';

import React from 'react';
import type { ComponentProps } from 'react';
import {
  act,
  fireEvent,
  render,
  userEvent,
  screen,
} from '@testing-library/react-native';
import { Image } from 'react-native';
import ImageEditor from '@react-native-community/image-editor';
import { kitTestIDs } from '#components/testIDs';
import { profileTestIDs } from '#features/profile/testIDs';
import { useStore } from '#store';
import { ImageCropScreen } from '../ImageCropScreen';

type ImageCropScreenProps = ComponentProps<typeof ImageCropScreen>;

const mockGoBack = jest.fn();
jest.mock('#hooks/navigation/useAppNavigation', () => ({
  useAppNavigation: () => ({ goBack: mockGoBack }),
}));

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

const defaultProps: ImageCropScreenProps = {
  route: {
    params: {
      imageFile: {
        uri: 'file://test-image.jpg',
        fileName: 'test.jpg',
        fileSize: 500000,
        type: 'image/jpeg',
      },
    },
  },
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ImageCropScreen', () => {
  it('renders crop photo title', () => {
    render(<ImageCropScreen {...defaultProps} />);
    // Title and button both have 'Crop Photo' text
    expect(screen.getAllByText('Crop Photo').length).toBeGreaterThanOrEqual(1);
  });

  it('shows loading instructions initially', () => {
    render(<ImageCropScreen {...defaultProps} />);
    expect(screen.getByText('Loading image...')).toBeTruthy();
  });

  it('renders crop button', () => {
    render(<ImageCropScreen {...defaultProps} />);
    // The button and header both say 'Crop Photo'
    expect(screen.getAllByText('Crop Photo').length).toBeGreaterThanOrEqual(2);
  });

  it('closes rather than goes back, being presented from the bottom', async () => {
    const user = userEvent.setup();
    render(<ImageCropScreen {...defaultProps} />);
    expect(screen.queryByTestId(kitTestIDs.headerBackButton)).toBeNull();
    await user.press(screen.getByTestId(kitTestIDs.headerCloseButton));
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('leaves the cropped photo for the upload screen, then goes back', async () => {
    const user = userEvent.setup();
    render(<ImageCropScreen {...defaultProps} />);
    fireEvent(screen.getByTestId(profileTestIDs.cropSourceImage), 'load');

    const cropButton = screen.getAllByText('Crop Photo').at(-1);
    if (!cropButton) throw new Error('no crop button');
    await user.press(cropButton);
    const crop = jest.mocked(ImageEditor.cropImage).mock.results.at(-1);
    await act(async () => {
      await crop?.value;
    });
    expect(mockGoBack).toHaveBeenCalled();

    expect(useStore.getState().takePendingCroppedImage()).toEqual(
      expect.objectContaining({
        uri: 'cropped-uri',
        fileName: 'cropped_test.jpg',
        type: 'image/jpeg',
      }),
    );
  });
});
