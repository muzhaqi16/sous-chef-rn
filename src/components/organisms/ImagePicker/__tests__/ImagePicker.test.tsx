'use no memo';
import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { Text } from '#components/atoms/Text';
import { ImagePicker } from '#components/organisms/ImagePicker/ImagePicker';
import type { ImageFile } from '#types/media';
import { t } from '#i18n';

const TAKEN = {
  uri: 'file:///taken.jpg',
  type: 'image/jpeg',
  fileName: 'taken.jpg',
  fileSize: 120_000,
};
const PICKED = [
  { ...TAKEN, uri: 'file:///first.jpg', fileName: 'first.jpg' },
  { ...TAKEN, uri: 'file:///second.jpg', fileName: 'second.jpg' },
];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(launchCamera).mockResolvedValue({ assets: [TAKEN] });
  jest.mocked(launchImageLibrary).mockResolvedValue({ assets: PICKED });
});

describe('ImagePicker', () => {
  it('takes a photo from its button and hands it back', async () => {
    const onImageSelected = jest.fn<void, [ImageFile]>();
    const handedBack = new Promise<ImageFile>(resolve => {
      onImageSelected.mockImplementation(resolve);
    });
    renderOnDevice(<ImagePicker onImageSelected={onImageSelected} />);
    const user = userEvent.setup();

    await user.press(screen.getByText(t('imagePicker.addPhoto')));
    await user.press(screen.getByText(t('labels.takePhoto')));

    expect(await act(() => handedBack)).toEqual(TAKEN);
  });

  it('hands back every photo picked from the library when it takes several', async () => {
    const onMultiImageSelected = jest.fn<void, [ImageFile[]]>();
    const handedBack = new Promise<ImageFile[]>(resolve => {
      onMultiImageSelected.mockImplementation(resolve);
    });
    renderOnDevice(
      <ImagePicker
        onImageSelected={jest.fn()}
        multiSelect
        onMultiImageSelected={onMultiImageSelected}
      />,
    );
    const user = userEvent.setup();

    await user.press(screen.getByText(t('imagePicker.addPhoto')));
    await user.press(screen.getByText(t('imagePicker.chooseFromLibrary')));

    expect(await act(() => handedBack)).toEqual(PICKED);
  });

  it('closes on Cancel and opens neither the camera nor the library', async () => {
    renderOnDevice(<ImagePicker onImageSelected={jest.fn()} />);
    const user = userEvent.setup();

    await user.press(screen.getByText(t('imagePicker.addPhoto')));
    await user.press(screen.getByText(t('labels.cancel')));

    expect(screen.queryByText(t('labels.takePhoto'))).not.toBeOnTheScreen();
    expect(launchCamera).not.toHaveBeenCalled();
    expect(launchImageLibrary).not.toHaveBeenCalled();
  });

  it('opens nothing while disabled', async () => {
    renderOnDevice(<ImagePicker onImageSelected={jest.fn()} disabled />);

    await userEvent.setup().press(screen.getByText(t('imagePicker.addPhoto')));

    expect(screen.queryByText(t('labels.takePhoto'))).not.toBeOnTheScreen();
  });

  it('opens from what it wraps, in place of its own button', async () => {
    renderOnDevice(
      <ImagePicker onImageSelected={jest.fn()}>
        <Text role="body">Custom Trigger</Text>
      </ImagePicker>,
    );

    expect(screen.queryByText(t('imagePicker.addPhoto'))).not.toBeOnTheScreen();
    await userEvent.setup().press(screen.getByText('Custom Trigger'));
    expect(screen.getByText(t('labels.takePhoto'))).toBeOnTheScreen();
  });
});
