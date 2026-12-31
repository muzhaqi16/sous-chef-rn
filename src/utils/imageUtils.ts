import {
  imageUrl,
  isFullUrl,
  PHOTO_PERSPECTIVES,
  RENDITION_KINDS,
  type ImageRendition,
  type ImageSize,
  type ImageSource,
  type PhotoPerspective,
  type RenditionKind,
} from '#domain/image';
import { logger } from '#utils/environment';
import { isRecord } from '#utils/isRecord';
import { isTranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';

// =============================================================================
// IMAGE SIZE SELECTION
// =============================================================================

export type PreferredSize = ImageSize;

type ImageVariant = Pick<ImageRendition, 'url' | 'kind'>;

const PREFERRED_SIZE_TO_KIND: Partial<Record<PreferredSize, RenditionKind>> = {
  thumbnail: 'THUMBNAIL',
  small: 'THUMBNAIL',
  medium: 'SIZE_512',
  large: 'SIZE_512',
};

const renditionsOf = (images: unknown): ImageRendition[] =>
  Array.isArray(images)
    ? images.flatMap((image: unknown) =>
        isRecord(image) && typeof image.url === 'string'
          ? [
              {
                kind: RENDITION_KINDS.find(kind => kind === image.kind) ?? null,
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
        image?: { url?: string; source?: ImageSource } | null;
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

// --- Gallery (Item.photos) ---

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
 * `confirmItemImageUpload` takes. Unknown values return undefined so the
 * upload still goes through untagged rather than failing validation.
 */
export function toImagePerspective(
  perspective: string | null | undefined,
): PhotoPerspective | undefined {
  if (!perspective) return undefined;
  const lowerCased = perspective.toLowerCase();
  return PHOTO_PERSPECTIVES.find(value => value.toLowerCase() === lowerCased);
}

/**
 * Takes `t` rather than returning English: these are visible captions, and a
 * hardcoded table puts "Nutrition" inside otherwise-Spanish UI. An unrecognised
 * provider perspective falls back to its capitalized raw form.
 */
export function getPerspectiveLabel(
  perspective: string,
  t: Translate<'common'>,
): string {
  // `ItemPhoto.perspective` is a server String, so only the copy knows the set.
  const key = `itemPhotos.perspective.${perspective}`;
  return isTranslationKey(key, 'common')
    ? t(key)
    : perspective.charAt(0).toUpperCase() + perspective.slice(1);
}
