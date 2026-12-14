import { useImageUpload } from '#hooks/data/useImageUpload';
import type { ImageFile } from '#types/media';

/** Puts a photo on the person's profile as their avatar: confirming its upload sets it. */
export function useProfilePhotoUpload() {
  const { uploadProfileImage } = useImageUpload();

  /** Resolves whether the photo was uploaded; a failed upload is alerted. */
  const uploadProfilePhoto = async (file: ImageFile): Promise<boolean> =>
    (await uploadProfileImage(file)) !== null;

  return { uploadProfilePhoto };
}
