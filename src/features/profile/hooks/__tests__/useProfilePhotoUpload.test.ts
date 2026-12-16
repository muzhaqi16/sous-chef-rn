import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { ObjectStorage } from '#/test-utils/builders/objectStorage';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { useAccount } from '#entities/account/accountData';
import {
  ConfirmProfileImageUploadDocument,
  CreateImageUploadUrlDocument,
} from '#operations/image/imageUpload.generated';
import { UpdateUserProfileDocument } from '#operations/auth/user.generated';
import { useStore } from '#store';
import { useUpdateProfile } from '../useUpdateProfile';
import { useProfilePhotoUpload } from '../useProfilePhotoUpload';

const PHOTO = {
  uri: 'file:///avatar.jpg',
  type: 'image/jpeg',
  fileName: 'avatar.jpg',
  fileSize: 120_000,
  width: 800,
  height: 800,
};
const AVATAR = 'https://cdn.example/avatars/user-1.jpg';

const refused: AnswerOf<typeof UpdateUserProfileDocument> = {
  updateProfile: {
    __typename: 'ValidationError',
    code: 'VALIDATION_FAILED',
    disposition: 'FAIL',
    message: 'Not a name',
    issues: [],
  },
};

/** A server that confirms the photo and refuses the profile edit once released. */
const server = () =>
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
        url: AVATAR,
      },
    })
    .answers(UpdateUserProfileDocument, refused)
    .holds(UpdateUserProfileDocument);

function renderUpload(edge: EdgeServer) {
  return renderHookOnDevice(
    () => {
      const { account } = useAccount();
      return {
        ...useProfilePhotoUpload(),
        ...useUpdateProfile(account?.profile ?? null),
        profile: account?.profile,
      };
    },
    {
      seed: [
        anAccount({
          id: 'user-1',
          profile: { firstName: 'Ana', avatar: null },
        }),
      ],
      link: edge.link,
    },
  );
}

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    isOnline: true,
    apiReachable: true,
  });
});

afterEach(() => {
  useStore.setState({ user: null });
});

describe('a confirmed profile photo', () => {
  it('shows at once, and a refused profile edit still goes back to the name the server holds', async () => {
    const storage = new ObjectStorage();
    const edge = server();
    const { result } = renderUpload(edge);

    await act(async () => {
      void result.current.updateProfile({ firstName: 'Annie' });
    });
    await edge.receives(UpdateUserProfileDocument);
    expect(result.current.profile?.firstName).toBe('Annie');

    let uploaded = false;
    await act(async () => {
      uploaded = await result.current.uploadProfilePhoto(PHOTO);
    });
    storage.restore();
    expect(uploaded).toBe(true);
    expect(result.current.profile?.avatar).toBe(AVATAR);

    await edge.release(UpdateUserProfileDocument);
    await act(async () => undefined);

    expect(result.current.profile).toMatchObject({
      firstName: 'Ana',
      avatar: AVATAR,
    });
  });
});
