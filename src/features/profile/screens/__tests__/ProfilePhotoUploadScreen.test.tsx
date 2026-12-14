import React from 'react';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { anAccount } from '#/test-utils/builders/account';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import {
  ConfirmProfileImageUploadDocument,
  CreateImageUploadUrlDocument,
} from '#operations/image/imageUpload.generated';
import { UpdateUserProfileDocument } from '#operations/auth/user.generated';
import { kitTestIDs } from '#components/testIDs';
import { Screen } from '#components/templates/Screen';
import { CachedImage } from '#components/atoms/CachedImage';
import { ProfilePhotoUploadScreen } from '../ProfilePhotoUploadScreen';
import { ProfileScreen } from '../ProfileScreen';

jest.mock('#hooks/navigation/useAppNavigation');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const PICKED = {
  uri: 'file:///picked.jpg',
  type: 'image/jpeg',
  fileName: 'picked.jpg',
  fileSize: 120_000,
  width: 800,
  height: 800,
};
// Told apart from the pick by its type, which is what the upload asks a URL for.
const CROPPED = {
  ...PICKED,
  uri: 'file:///cropped.png',
  fileName: 'cropped.png',
  type: 'image/png',
};

/** The photo screen of an account with no avatar yet, over `server`. */
function openUpload(server = new EdgeServer()) {
  renderOnDevice(<ProfilePhotoUploadScreen />, {
    seed: [anAccount({ id: 'user-1', profile: { avatar: null } })],
    link: server.link,
  });
  return server;
}

/** The photo screen over the profile it opened from, as the stack holds them. */
async function openUploadOverProfile(server: EdgeServer) {
  renderOnDevice(
    <>
      <ProfileScreen />
      <ProfilePhotoUploadScreen />
    </>,
    {
      seed: [anAccount({ id: 'user-1', profile: { avatar: null } })],
      link: server.link,
    },
  );
  // The device's biometrics answer a few promise turns after mount.
  await act(async () => undefined);
  return server;
}

/** The photo the profile's hero shows, or null when it shows none. */
const heroPhoto = (): unknown =>
  within(screen.getByLabelText(t('a11y.changePhoto')))
    .UNSAFE_queryAllByType(CachedImage)
    .at(0)?.props.uri ?? null;

async function pick(user: ReturnType<typeof userEvent.setup>) {
  jest.mocked(launchImageLibrary).mockResolvedValue({ assets: [PICKED] });
  await user.press(screen.getByText(t('profile.selectPhoto')));
}

/** A server that hands out an upload URL and confirms the upload. */
const uploading = () =>
  new EdgeServer()
    .answers(CreateImageUploadUrlDocument, {
      createImageUploadUrl: {
        __typename: 'CreateImageUploadUrlPayload',
        url: 'https://store.example/upload',
        key: 'avatars/user-1.jpg',
        fields: [],
      },
    })
    .answers(ConfirmProfileImageUploadDocument, {
      confirmProfileImageUpload: {
        __typename: 'ConfirmProfileImageUploadPayload',
        url: 'https://cdn.example/avatars/user-1.jpg',
      },
    });

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    pendingCroppedImage: null,
    isOnline: true,
    apiReachable: true,
  });
});

describe('the profile photo screen', () => {
  it('offers a photo taken or picked, and closes from its header', async () => {
    openUpload();

    expect(
      screen.getByText(t('profile.choosePicturePersonalize')),
    ).toBeTruthy();
    expect(screen.getByText(t('labels.takePhoto'))).toBeTruthy();
    await userEvent
      .setup()
      .press(
        within(screen.UNSAFE_getByType(Screen)).getByTestId(
          kitTestIDs.headerCloseButton,
        ),
      );

    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });

  it('shows a picked photo, offers its crop, and starts over on request', async () => {
    openUpload();
    const user = userEvent.setup();

    await pick(user);
    expect(screen.getByText(t('profile.tapCropToAdjust'))).toBeTruthy();
    await user.press(screen.getByLabelText(t('a11y.cropPhoto')));
    expect(mockNav.toImageCrop).toHaveBeenCalledWith({
      imageFile: expect.objectContaining({ uri: PICKED.uri }),
    });

    await user.press(screen.getByText(t('profile.chooseDifferentPhoto')));
    expect(
      screen.getByText(t('profile.choosePicturePersonalize')),
    ).toBeTruthy();
  });

  it('takes back a cropped photo, offering no second crop, and uploads that one', async () => {
    const storage = new ObjectStorage();
    const server = openUpload(
      uploading().holds(ConfirmProfileImageUploadDocument),
    );
    const user = userEvent.setup();
    await pick(user);

    // The crop screen hands its result back through the store.
    act(() => {
      useStore.getState().setPendingCroppedImage(CROPPED);
    });
    act(() => {
      jest
        .requireMock('@react-navigation/native')
        .useFocusEffect.mock.calls.at(-1)?.[0]();
    });
    expect(screen.getByText(t('profile.photoReadyToUpload'))).toBeTruthy();
    expect(screen.queryByLabelText(t('a11y.cropPhoto'))).not.toBeOnTheScreen();

    await user.press(screen.getByText(t('profile.uploadPhoto')));
    await server.receives(ConfirmProfileImageUploadDocument);
    storage.restore();

    expect(server.requestsFor(CreateImageUploadUrlDocument)).toMatchObject([
      { input: { mime: CROPPED.type } },
    ]);
    expect(storage.posted.mock.calls).toEqual([
      ['https://store.example/upload'],
    ]);
    expect(server.requestsFor(ConfirmProfileImageUploadDocument)).toEqual([
      { input: { key: 'avatars/user-1.jpg' } },
    ]);
  });

  it('drops a crop when another photo is picked', async () => {
    openUpload();
    const user = userEvent.setup();
    await pick(user);
    act(() => {
      useStore.getState().setPendingCroppedImage(CROPPED);
    });
    act(() => {
      jest
        .requireMock('@react-navigation/native')
        .useFocusEffect.mock.calls.at(-1)?.[0]();
    });

    await user.press(screen.getByText(t('profile.chooseDifferentPhoto')));
    await pick(user);

    expect(screen.getByText(t('profile.tapCropToAdjust'))).toBeTruthy();
  });

  it('stays open while the upload is out', async () => {
    const server = openUpload(
      new EdgeServer().holds(CreateImageUploadUrlDocument),
    );
    const user = userEvent.setup();
    await pick(user);
    await user.press(screen.getByText(t('profile.uploadPhoto')));
    await server.receives(CreateImageUploadUrlDocument);

    await user.press(
      within(screen.UNSAFE_getByType(Screen)).getByTestId(
        kitTestIDs.headerCloseButton,
      ),
    );

    expect(mockNav.goBack).not.toHaveBeenCalled();
  });

  // The confirm sets the avatar: the profile write takes none.
  it('leaves once the upload is confirmed, writing no profile', async () => {
    const storage = new ObjectStorage();
    const server = openUpload(uploading());
    const user = userEvent.setup();
    await pick(user);

    await user.press(screen.getByText(t('profile.uploadPhoto')));
    await server.answered(ConfirmProfileImageUploadDocument);
    await act(async () => undefined);
    storage.restore();

    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(UpdateUserProfileDocument)).toEqual([]);
  });

  it('shows the new photo on the profile once the upload is confirmed, before any sync', async () => {
    const storage = new ObjectStorage();
    const server = await openUploadOverProfile(uploading());
    const user = userEvent.setup();
    expect(heroPhoto()).toBeNull();
    await pick(user);

    await user.press(screen.getByText(t('profile.uploadPhoto')));
    await server.answered(ConfirmProfileImageUploadDocument);
    await act(async () => undefined);
    storage.restore();

    expect(heroPhoto()).toBe('https://cdn.example/avatars/user-1.jpg');
  });

  it('says so when the upload fails, and stays', async () => {
    const storage = new ObjectStorage().answersNext(500);
    const server = openUpload(uploading());
    const user = userEvent.setup();
    await pick(user);

    await user.press(screen.getByText(t('profile.uploadPhoto')));
    await server.answered(CreateImageUploadUrlDocument);
    await act(async () => undefined);
    storage.restore();

    expect(alertService.alert).toHaveBeenCalled();
    expect(mockNav.goBack).not.toHaveBeenCalled();
  });
});
