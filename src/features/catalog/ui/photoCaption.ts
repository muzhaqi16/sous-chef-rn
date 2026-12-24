import type { PhotoPerspective } from '#domain/image';
import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';

const PERSPECTIVE_CAPTIONS: Record<
  PhotoPerspective,
  TranslationKey<'catalog'>
> = {
  FRONT: 'itemPhotos.perspective.front',
  BACK: 'itemPhotos.perspective.back',
  LEFT: 'itemPhotos.perspective.left',
  RIGHT: 'itemPhotos.perspective.right',
  TOP: 'itemPhotos.perspective.top',
  NUTRITION_LABEL: 'itemPhotos.perspective.nutrition_label',
  INGREDIENT_LIST: 'itemPhotos.perspective.ingredient_list',
};

/** The side of the item a photo shows, as captioned; none when it states none. */
export function photoCaption(
  perspective: PhotoPerspective | null,
  t: Translate<'catalog'>,
): string | null {
  return perspective ? t(PERSPECTIVE_CAPTIONS[perspective]) : null;
}
