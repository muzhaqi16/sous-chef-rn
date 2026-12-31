import type { SelectedImage } from '#features/catalog/types';
import type { ImageFile } from '#types/media';
import { CAPTURE_PERSPECTIVES } from '#utils/imageUtils';

/** The most photos one item form takes. */
export const MAX_ITEM_PHOTOS = 6;

/**
 * Exactly one main photo where one can be picked, so the star is never shown
 * with nothing selected. The first seeds it, matching what the server would
 * pick for a fresh item.
 */
const withMainPhoto = (
  photos: SelectedImage[],
  picksMain: boolean,
): SelectedImage[] => {
  if (!picksMain || photos.some(photo => photo.isPrimary)) return photos;
  return photos.map((photo, index) =>
    index === 0 ? { ...photo, isPrimary: true } : photo,
  );
};

/** The first side no photo shows yet, else the front. */
const nextPerspective = (photos: readonly SelectedImage[]): string =>
  CAPTURE_PERSPECTIVES.find(
    perspective => !photos.some(photo => photo.perspective === perspective),
  ) ?? 'front';

/**
 * The photos with `files` added, up to `max`, each filed under a side none
 * shows yet: the sides reach confirmItemImageUpload, so a collision is
 * persisted catalog data.
 */
export function withPhotosAdded(
  photos: readonly SelectedImage[],
  files: readonly ImageFile[],
  { max, picksMain }: { max: number; picksMain: boolean },
): SelectedImage[] {
  const added = [...photos];
  for (const file of files) {
    if (added.length >= max) break;
    added.push({ ...file, perspective: nextPerspective(added) });
  }
  return withMainPhoto(added, picksMain);
}

/** The photos without one. Another takes over as main, or the upload would
 *  silently leave the item's existing one in place. */
export const withPhotoRemoved = (
  photos: readonly SelectedImage[],
  index: number,
  picksMain: boolean,
): SelectedImage[] =>
  withMainPhoto(
    photos.filter((_, i) => i !== index),
    picksMain,
  );

/** The photos with one filed under another side. */
export const withPerspective = (
  photos: readonly SelectedImage[],
  index: number,
  perspective: string,
): SelectedImage[] =>
  photos.map((photo, i) => (i === index ? { ...photo, perspective } : photo));

/** The photos with one as the only main photo. */
export const withMainPhotoAt = (
  photos: readonly SelectedImage[],
  index: number,
): SelectedImage[] =>
  photos.map((photo, i) => ({ ...photo, isPrimary: i === index }));
