'use no memo';

import {
  resolveImageUrl,
  getPerspectiveLabel,
  photoDisplayUrl,
  toImagePerspective,
} from '../imageUtils';
import {
  EntryImageSource,
  ImageKind,
  ImagePerspective,
} from '#graphql/generated/schemaTypes';

describe('imageUtils', () => {
  // ==========================================================================
  // photoDisplayUrl
  // ==========================================================================
  describe('photoDisplayUrl', () => {
    it('prefers the SIZE_512 rendition at large', () => {
      const photo = {
        url: 'https://cdn.example.com/original.jpg',
        variants: [
          {
            url: 'https://cdn.example.com/thumb.jpg',
            kind: ImageKind.Thumbnail,
          },
          { url: 'https://cdn.example.com/512.jpg', kind: ImageKind.Size_512 },
        ],
      };
      expect(photoDisplayUrl(photo, 'large')).toBe(
        'https://cdn.example.com/512.jpg',
      );
    });

    it('prefers the THUMBNAIL rendition at small', () => {
      const photo = {
        url: 'https://cdn.example.com/original.jpg',
        variants: [
          {
            url: 'https://cdn.example.com/thumb.jpg',
            kind: ImageKind.Thumbnail,
          },
          { url: 'https://cdn.example.com/512.jpg', kind: ImageKind.Size_512 },
        ],
      };
      expect(photoDisplayUrl(photo, 'small')).toBe(
        'https://cdn.example.com/thumb.jpg',
      );
    });

    // Renditions are generated asynchronously; a photo uploaded seconds ago has
    // none, and must still render rather than showing a broken frame.
    it('falls back to the original when renditions are missing', () => {
      const photo = {
        url: 'https://cdn.example.com/original.jpg',
        variants: [],
      };
      expect(photoDisplayUrl(photo, 'large')).toBe(
        'https://cdn.example.com/original.jpg',
      );
    });

    it('falls back to the original when the requested size has no rendition', () => {
      const photo = {
        url: 'https://cdn.example.com/original.jpg',
        variants: [
          {
            url: 'https://cdn.example.com/thumb.jpg',
            kind: ImageKind.Thumbnail,
          },
        ],
      };
      expect(photoDisplayUrl(photo, 'xlarge')).toBe(
        'https://cdn.example.com/original.jpg',
      );
    });
  });

  // ==========================================================================
  // toImagePerspective
  // ==========================================================================
  describe('toImagePerspective', () => {
    it('maps every capture perspective to its enum member', () => {
      expect(toImagePerspective('front')).toBe(ImagePerspective.Front);
      expect(toImagePerspective('back')).toBe(ImagePerspective.Back);
      expect(toImagePerspective('left')).toBe(ImagePerspective.Left);
      expect(toImagePerspective('right')).toBe(ImagePerspective.Right);
      expect(toImagePerspective('top')).toBe(ImagePerspective.Top);
      expect(toImagePerspective('nutrition_label')).toBe(
        ImagePerspective.NutritionLabel,
      );
      expect(toImagePerspective('ingredient_list')).toBe(
        ImagePerspective.IngredientList,
      );
    });

    it('is case-insensitive', () => {
      expect(toImagePerspective('FRONT')).toBe(ImagePerspective.Front);
    });

    // Undefined (not a throw) so an unrecognised angle uploads untagged rather
    // than failing input validation and losing the photo.
    it('returns undefined for unknown or empty values', () => {
      expect(toImagePerspective('sideways')).toBeUndefined();
      expect(toImagePerspective('')).toBeUndefined();
      expect(toImagePerspective(null)).toBeUndefined();
      expect(toImagePerspective(undefined)).toBeUndefined();
    });
  });

  // ==========================================================================
  // getPerspectiveLabel
  // ==========================================================================
  describe('getPerspectiveLabel', () => {
    // Stand-in for i18next: returns the key so the test can assert which one was
    // asked for. Whether a key exists is read from the loaded copy.
    const translate = (key: string) => key;

    it('looks the label up under itemPhotos.perspective', () => {
      expect(getPerspectiveLabel('front', translate)).toBe(
        'itemPhotos.perspective.front',
      );
      expect(getPerspectiveLabel('nutrition_label', translate)).toBe(
        'itemPhotos.perspective.nutrition_label',
      );
    });

    // A provider can supply a perspective outside our set; a capitalized raw
    // value beats showing a missing-key marker.
    it('falls back to the capitalized raw value for an unknown perspective', () => {
      expect(getPerspectiveLabel('custom', translate)).toBe('Custom');
      expect(getPerspectiveLabel('topDown', translate)).toBe('TopDown');
    });
  });

  // ==========================================================================
  // resolveImageUrl
  // ==========================================================================
  describe('resolveImageUrl', () => {
    it('returns null for null source', () => {
      expect(resolveImageUrl(null)).toBeNull();
    });

    it('returns null for undefined source', () => {
      expect(resolveImageUrl(undefined)).toBeNull();
    });

    it('resolves from nested item.images variants first', () => {
      const source = {
        item: {
          images: [
            { url: 'https://cdn.example.com/thumb.jpg', kind: 'THUMBNAIL' },
          ],
        },
      };
      expect(resolveImageUrl(source, 'small')).toBe(
        'https://cdn.example.com/thumb.jpg',
      );
    });

    // The household's choice is the entry's photo, wherever the entry shows.
    it("leads with the household's own photo over the item's", () => {
      const source = {
        image: {
          url: 'https://signed.example.com/own.jpg',
          source: EntryImageSource.Household,
        },
        item: {
          images: [
            { url: 'https://cdn.example.com/thumb.jpg', kind: 'THUMBNAIL' },
          ],
        },
      };
      expect(resolveImageUrl(source)).toBe(
        'https://signed.example.com/own.jpg',
      );
    });

    // A catalog-sourced `image` is the item's photo, served better sized.
    it('keeps the sized variant when the entry shows the catalog photo', () => {
      const source = {
        image: {
          url: 'https://cdn.example.com/original.jpg',
          source: EntryImageSource.Catalog,
        },
        item: {
          images: [
            { url: 'https://cdn.example.com/thumb.jpg', kind: 'THUMBNAIL' },
          ],
        },
      };
      expect(resolveImageUrl(source, 'small')).toBe(
        'https://cdn.example.com/thumb.jpg',
      );
    });

    // The viewer's pending upload is in none of the item's fields.
    it("ends on the viewer's own pending photo", () => {
      const source = {
        image: {
          url: 'https://cdn.example.com/pending-thumb.jpg',
          source: EntryImageSource.Pending,
        },
        item: { imageUrl: null, images: [] },
      };
      expect(resolveImageUrl(source)).toBe(
        'https://cdn.example.com/pending-thumb.jpg',
      );
    });

    it('resolves from own images variants second', () => {
      const source = {
        images: [{ url: 'https://cdn.example.com/512.jpg', kind: 'SIZE_512' }],
      };
      expect(resolveImageUrl(source, 'medium')).toBe(
        'https://cdn.example.com/512.jpg',
      );
    });

    it('resolves from own imageUrl third', () => {
      const source = {
        imageUrl: 'https://cdn.example.com/own.jpg',
      };
      expect(resolveImageUrl(source)).toBe('https://cdn.example.com/own.jpg');
    });

    it('does not return non-URL imageUrl', () => {
      const source = {
        imageUrl: 'just-a-filename.jpg',
        item: { imageUrl: 'https://cdn.example.com/nested.jpg' },
      };
      expect(resolveImageUrl(source)).toBe(
        'https://cdn.example.com/nested.jpg',
      );
    });

    it('resolves from nested item as fallback', () => {
      const source = {
        item: {
          imageUrl: 'https://cdn.example.com/item.jpg',
        },
      };
      expect(resolveImageUrl(source)).toBe('https://cdn.example.com/item.jpg');
    });

    it('returns null when nothing matches', () => {
      const source = {};
      expect(resolveImageUrl(source)).toBeNull();
    });

    it('defaults to small preferred size', () => {
      const source = {
        images: [
          { url: 'https://cdn.example.com/thumb.jpg', kind: 'THUMBNAIL' },
        ],
      };
      // 'small' maps to THUMBNAIL
      expect(resolveImageUrl(source)).toBe('https://cdn.example.com/thumb.jpg');
    });
  });
});
