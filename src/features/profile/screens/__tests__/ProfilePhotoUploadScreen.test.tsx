import React from 'react';
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { heldAccountRow } from '#entities/user/accountRow';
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
import { ProfilePhotoUploadScreen } from '../ProfilePhotoUploadScreen';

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

/**
 * The object store the file is posted to: the network boundary under the
 * upload. It answers each upload with `status` once sent.
 */
function stubUploads(status: number) {
  class UploadRequest {
    status = 0;
    statusText = '';
    timeout = 0;
    upload = { onprogress: null };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    open() {}
    setRequestHeader() {}
    abort() {}
    send() {
      this.status = status;
      queueMicrotask(() => this.onload?.());
    }
  }
  const real = globalThis.XMLHttpRequest;
  const install = (value: unknown) => {
    Object.defineProperty(globalThis, 'XMLHttpRequest', {
      value,
      configurable: true,
      writable: true,
    });
  };
  install(UploadRequest);
  return {
    restore: () => {
      install(real);
    },
  };
}

/** The photo screen of an account with no avatar yet, over `server`. */
function openUpload(server = new EdgeServer()) {
  renderOnDevice(<ProfilePhotoUploadScreen />, {
    seed: [anAccount({ id: 'user-1', profile: { avatar: null } })],
    link: server.link,
  });
  return server;
}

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
      emailVerified: true,
      onBoarded: true,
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
    const uploads = stubUploads(204);
    const server = openUpload(uploading().holds(UpdateUserProfileDocument));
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
    await server.receives(UpdateUserProfileDocument);
    uploads.restore();

    expect(server.requestsFor(CreateImageUploadUrlDocument)).toMatchObject([
      { input: { mime: CROPPED.type } },
    ]);
    expect(server.requestsFor(UpdateUserProfileDocument)).toMatchObject([
      { input: { avatar: 'https://cdn.example/avatars/user-1.jpg' } },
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

  it("leaves once the avatar is set, showing it on the account's row", async () => {
    const uploads = stubUploads(204);
    const avatar = 'https://cdn.example/avatars/user-1.jpg';
    const server = openUpload(
      uploading().answers(UpdateUserProfileDocument, {
        updateProfile: {
          __typename: 'UpdateProfilePayload',
          userProfile: {
            avatar,
            user: { id: 'user-1', profile: { avatar } },
          },
        },
      }),
    );
    const user = userEvent.setup();
    await pick(user);

    await user.press(screen.getByText(t('profile.uploadPhoto')));
    await server.answered(UpdateUserProfileDocument);
    await act(async () => undefined);
    uploads.restore();

    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
    expect(heldAccountRow('user-1')?.profile?.avatar).toBe(avatar);
  });

  it('says so when the upload fails, and stays', async () => {
    const uploads = stubUploads(500);
    const server = openUpload(uploading());
    const user = userEvent.setup();
    await pick(user);

    await user.press(screen.getByText(t('profile.uploadPhoto')));
    await server.answered(CreateImageUploadUrlDocument);
    await act(async () => undefined);
    uploads.restore();

    expect(alertService.alert).toHaveBeenCalled();
    expect(mockNav.goBack).not.toHaveBeenCalled();
  });
});
