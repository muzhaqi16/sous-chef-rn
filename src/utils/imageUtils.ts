import {
  imageUrl,
  isFullUrl,
  type ImageRendition,
  type ImageSize,
} from '#domain/image';
import {
  ImageKind,
  ImagePerspective,
  type EntryImageSource,
  type ItemImage,
} from '#graphql/generated/schemaTypes';
import { logger } from '#utils/environment';
import { isRecord } from '#utils/isRecord';
import { isTranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';

// =============================================================================
// IMAGE SIZE SELECTION
// =============================================================================

export type PreferredSize = ImageSize;

type ImageVariant = Pick<ItemImage, 'url' | 'kind'>;

const PREFERRED_SIZE_TO_KIND: Partial<Record<PreferredSize, ImageKind>> = {
  thumbnail: ImageKind.Thumbnail,
  small: ImageKind.Thumbnail,
  medium: ImageKind.Size_512,
  large: ImageKind.Size_512,
};

/**
 * Pick the best URL from API-generated image variants.
 * Falls back to MAIN kind if the preferred kind is missing.
 */
export function pickImageUrl(
  images: ImageVariant[] | null | undefined,
  preferredKind: ImageKind,
): string | null {
  if (!images || images.length === 0) return null;
  return (
    images.find(img => img.kind === preferredKind)?.url ??
    images.find(img => img.kind === ImageKind.Main)?.url ??
    null
  );
}

const renditionsOf = (images: unknown): ImageRendition[] =>
  Array.isArray(images)
    ? images.flatMap((image: unknown) =>
        isRecord(image) && typeof image.url === 'string'
          ? [
              {
                kind:
                  Object.values(ImageKind).find(kind => kind === image.kind) ??
                  null,
                url: image.url,
              },
            ]
          : [],
      )
    : [];

/**
 * The LIST/CARD path over any of the common source shapes: an entry's `image`
 * (the household's choice, or the viewer's own pending photo), `Item.images`
 * (at most one row, the primary photo's best asset) and the original upload.
 * A gallery screen reads `Item.photos` via `photoDisplayUrl` instead.
 * `preferredSize` defaults to 'small'; pass 'large' for a detail screen.
 */
export function resolveImageUrl(
  source:
    | {
        image?: { url?: string; source?: EntryImageSource } | null;
        imageUrl?: string | null;
        images?: unknown;
        item?: { imageUrl?: string | null; images?: unknown } | null;
      }
    | null
    | undefined,
  preferredSize: PreferredSize = 'small',
): string | null {
  if (!source) return null;
  const { image, item } = source;
  const itemOriginal = item?.imageUrl;
  if (itemOriginal && !isFullUrl(itemOriginal)) {
    logger.warn(
      '[resolveImageUrl] Invalid imageUrl (not a full URL):',
      itemOriginal,
    );
  }
  return imageUrl(
    {
      entryImage: image?.url
        ? { url: image.url, source: image.source ?? 'CATALOG' }
        : null,
      renditions: [
        ...renditionsOf(item?.images),
        ...renditionsOf(source.images),
      ],
      originalUrl:
        source.imageUrl && isFullUrl(source.imageUrl)
          ? source.imageUrl
          : itemOriginal ?? null,
    },
    preferredSize,
  );
}

export const getItemImageUrl = (
  item: { imageUrl?: string | null; images?: unknown } | null | undefined,
  preferredSize: PreferredSize = 'small',
): string | null => {
  // 1. Try API-generated variants first
  const kind = PREFERRED_SIZE_TO_KIND[preferredSize];
  if (kind && Array.isArray(item?.images)) {
    const variant = pickImageUrl(item.images as ImageVariant[], kind);
    if (variant) return variant;
  }

  // 2. Try imageUrl (original upload)
  const original = item?.imageUrl;
  if (original) {
    // Only return valid URLs - filenames without full path are invalid
    // The API should be returning full CDN URLs, not just filenames
    if (!isFullUrl(original)) {
      logger.warn(
        '[getItemImageUrl] Invalid imageUrl (not a full URL):',
        original,
      );
      return null;
    }
    return original;
  }

  return null;
};

// --- Gallery (Item.photos) ---

/**
 * Not a product limit — `MultiImagePicker` caps uploads at 6. This bounds PUBLIC
 * catalog items, which aggregate provider images. Sized to hold the whole
 * perspective set (7) plus one, since `galleryPhotos` reserves a slot per
 * perspective before filling the rest.
 */
export const MAX_GALLERY_PHOTOS = 8;

/** The `Item.photos` shape these helpers need. Structural so the generated
 *  fragment type satisfies it without a cast. */
export interface PhotoLike {
  url: string;
  perspective?: string | null;
  variants?: readonly ImageVariant[] | null;
}

/**
 * `variants` is empty until the processing job runs, so the original `url` is
 * the documented fallback — a photo always has an asset, so never null.
 */
export function photoDisplayUrl(
  photo: PhotoLike,
  preferredSize: PreferredSize = 'large',
): string {
  const kind = PREFERRED_SIZE_TO_KIND[preferredSize];
  if (kind && photo.variants) {
    const variant = photo.variants.find(v => v.kind === kind);
    if (variant) return variant.url;
  }
  return photo.url;
}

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

// =============================================================================
// PERSPECTIVE
// =============================================================================

/**
 * Perspectives the capture flow offers, in gallery order. Matches the server's
 * ordering so the slot a user picks is the position the photo lands in.
 */
export const CAPTURE_PERSPECTIVES: string[] = [
  'front',
  'back',
  'left',
  'right',
  'top',
  'nutrition_label',
  'ingredient_list',
];

/**
 * Map the lower-cased perspective the picker works in to the `ImagePerspective`
 * enum `confirmItemImageUpload` takes. Unknown values return undefined so the
 * upload still goes through untagged rather than failing validation.
 */
export function toImagePerspective(
  perspective: string | null | undefined,
): ImagePerspective | undefined {
  if (!perspective) return undefined;
  const lowerCased = perspective.toLowerCase();
  return Object.values(ImagePerspective).find(
    value => value.toLowerCase() === lowerCased,
  );
}

/**
 * Takes `t` rather than returning English: these are visible captions, and a
 * hardcoded table puts "Nutrition" inside otherwise-Spanish UI. An unrecognised
 * provider perspective falls back to its capitalized raw form.
 */
export function getPerspectiveLabel(perspective: string, t: Translate): string {
  // `ItemPhoto.perspective` is a server String, so only the copy knows the set.
  const key = `itemPhotos.perspective.${perspective}`;
  return isTranslationKey(key)
    ? t(key)
    : perspective.charAt(0).toUpperCase() + perspective.slice(1);
}
