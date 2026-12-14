import { useLandConfirmedAvatar } from '#entities/account/accountData';
import { useImageUpload } from '#hooks/data/useImageUpload';
import type { ImageFile } from '#types/media';

/** Puts a photo on the person's profile as their avatar: confirming its upload sets it. */
export function useProfilePhotoUpload() {
  const { uploadProfileImage } = useImageUpload();
  const landConfirmedAvatar = useLandConfirmedAvatar();

  /** Resolves whether the photo was uploaded; a failed upload is alerted. */
  const uploadProfilePhoto = async (file: ImageFile): Promise<boolean> => {
    const url = await uploadProfileImage(file);
    if (url === null) return false;
    landConfirmedAvatar(url);
    return true;
  };

  return { uploadProfilePhoto };
}
