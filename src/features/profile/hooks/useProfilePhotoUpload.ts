import { useImageUpload } from '#hooks/data/useImageUpload';
import type { ImageFile } from '#types/media';
import { useProfileData } from './useProfileData';
import { useUpdateProfile } from './useUpdateProfile';

/** Puts a photo on the person's profile as their avatar. */
export function useProfilePhotoUpload() {
  const { uploadProfileImage } = useImageUpload();
  // A refused avatar reverts on the account's row and is alerted there.
  const { updateProfile } = useUpdateProfile(useProfileData().profile);

  /** Resolves whether the photo was uploaded; a failed upload is alerted. */
  const uploadProfilePhoto = async (file: ImageFile): Promise<boolean> => {
    const imageUrl = await uploadProfileImage(file);
    if (!imageUrl) return false;
    await updateProfile({ avatar: imageUrl });
    return true;
  };

  return { uploadProfilePhoto };
}
