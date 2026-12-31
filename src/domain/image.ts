import type { PhotoCreditValue } from '#domain/attribution';

/** Where an entry's own image comes from. */
export type ImageSource = 'CATALOG' | 'HOUSEHOLD' | 'PENDING';

/** A size the server renders an item's photo at. */
export type RenditionKind =
  | 'MAIN'
  | 'SIZE_128'
  | 'SIZE_256'
  | 'SIZE_512'
  | 'THUMBNAIL';

export const RENDITION_KINDS: readonly RenditionKind[] = [
  'MAIN',
  'SIZE_128',
  'SIZE_256',
  'SIZE_512',
  'THUMBNAIL',
];

/** The side of a product a photo shows. */
export type PhotoPerspective =
  | 'BACK'
  | 'FRONT'
  | 'INGREDIENT_LIST'
  | 'LEFT'
  | 'NUTRITION_LABEL'
  | 'RIGHT'
  | 'TOP';

export const PHOTO_PERSPECTIVES: readonly PhotoPerspective[] = [
  'BACK',
  'FRONT',
  'INGREDIENT_LIST',
  'LEFT',
  'NUTRITION_LABEL',
  'RIGHT',
  'TOP',
];

/** The size a screen shows an image at. */
export type ImageSize = 'xlarge' | 'large' | 'medium' | 'small' | 'thumbnail';

export interface ImageRendition {
  readonly kind: RenditionKind | null;
  readonly url: string;
}

/** Where a photo of an item stands in review. */
export type PhotoStatus = 'APPROVED' | 'PENDING' | 'REJECTED';

/**
 * One photo of an item, with the sizes the server renders it at. A type, not
 * an interface, so Apollo's `useFragment` takes it as a store object.
 */
export type ItemPhoto = {
  readonly id: string;
  readonly url: string;
  /** The side of the item it shows (front, label, ingredients). */
  readonly perspective: PhotoPerspective | null;
  readonly isPrimary: boolean;
  readonly status: PhotoStatus;
  readonly imageCredit: PhotoCreditValue | null;
  readonly variants: readonly (ImageRendition & { readonly id: string })[];
};

/** An entry's own image: the household's photo or the item photo it picked. */
export interface EntryImage {
  readonly url: string;
  readonly source: ImageSource;
  /** The item photo it picked, when it picked one. */
  readonly catalogImageId: string | null;
}

/** What an entry can show of its item's photo. */
export interface ImageSet {
  /** The entry's own: the household's, the catalog's, or a pending photo. */
  readonly entryImage: {
    readonly url: string;
    readonly source: ImageSource;
  } | null;
  /** The item's renditions of its primary photo. */
  readonly renditions: readonly ImageRendition[];
  /** The item's original upload. */
  readonly originalUrl: string | null;
}

const RENDITION_FOR: Partial<Record<ImageSize, RenditionKind>> = {
  thumbnail: 'THUMBNAIL',
  small: 'THUMBNAIL',
  medium: 'SIZE_512',
  large: 'SIZE_512',
};

/** Whether `url` is a whole URL, never a bare file name. */
export const isFullUrl = (url: string): boolean =>
  url.startsWith('http://') || url.startsWith('https://');

/**
 * The URL to show: the household's own photo, else the item's rendition at
 * `size` (its MAIN one when that size is missing), else its original, else
 * the entry's own image, which is where a pending photo is. A catalog-sourced
 * entry image is the item's photo, which the renditions serve better sized.
 */
export function imageUrl(
  { entryImage, renditions, originalUrl }: ImageSet,
  size: ImageSize = 'small',
): string | null {
  if (entryImage?.source === 'HOUSEHOLD' && entryImage.url) {
    return entryImage.url;
  }
  const kind = RENDITION_FOR[size];
  const rendition = kind
    ? renditions.find(each => each.kind === kind) ??
      renditions.find(each => each.kind === 'MAIN')
    : undefined;
  if (rendition) return rendition.url;
  if (originalUrl && isFullUrl(originalUrl)) return originalUrl;
  return entryImage?.url ?? null;
}

/**
 * Not a product limit — `MultiImagePicker` caps uploads at 6. This bounds PUBLIC
 * catalog items, which aggregate provider images. Sized to hold the whole
 * perspective set (7) plus one, since `galleryPhotos` reserves a slot per
 * perspective before filling the rest.
 */
export const MAX_GALLERY_PHOTOS = 8;

/**
 * Structural rather than a generic constraint: constraining `T` makes TS infer
 * the constraint for a possibly-undefined argument and erase the element type at
 * every call site. A masked ref reads null, degrading to a plain in-order slice.
 */
function readPerspective(photo: unknown): string | null {
  if (
    typeof photo !== 'object' ||
    photo === null ||
    !('perspective' in photo)
  ) {
    return null;
  }
  const value = photo.perspective;
  return typeof value === 'string' ? value : null;
}

/**
 * Capped at `MAX_GALLERY_PHOTOS`, but a plain `slice(0, N)` is WRONG:
 * `Item.photos` puts an unbounded featured run before the front/back/
 * nutrition_label/… perspectives, so a slot is reserved per distinct perspective
 * first. Selection never changes ORDER — the gallery's paging depends on it.
 */
export function galleryPhotos<T>(photos: readonly T[] | null | undefined): T[] {
  if (!photos || photos.length === 0) return [];
  if (photos.length <= MAX_GALLERY_PHOTOS) return [...photos];

  const keep = new Set<number>();
  const seenPerspectives = new Set<string>();
  photos.forEach((photo, index) => {
    const perspective = readPerspective(photo);
    if (!perspective || seenPerspectives.has(perspective)) return;
    seenPerspectives.add(perspective);
    if (keep.size < MAX_GALLERY_PHOTOS) keep.add(index);
  });
  for (let i = 0; i < photos.length && keep.size < MAX_GALLERY_PHOTOS; i += 1) {
    keep.add(i);
  }

  return [...keep].sort((a, b) => a - b).flatMap(index => photos[index] ?? []);
}
