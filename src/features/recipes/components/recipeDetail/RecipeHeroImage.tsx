import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { CachedImage } from '#components/atoms/CachedImage';
import { recipesTestIDs } from '#features/recipes/testIDs';

interface RecipeHeroImageProps {
  imageUrl: string;
  externalId?: string;
  /** Hero height supplied by `CollapsingHeroDetail`'s renderHero callback
   *  (already grown by the top inset). */
  height: number;
}

/**
 * The recipe hero photo. Rendered as the first child of the detail ScrollView so
 * it scrolls away naturally; the action buttons live in the pinned action bar.
 */
export const RecipeHeroImage: React.FC<RecipeHeroImageProps> = ({
  imageUrl,
  externalId,
  height,
}) => (
  <CachedImage
    uri={imageUrl}
    style={[styles.image, { height }]}
    sharedTransitionTag={externalId ? `recipe-image-${externalId}` : undefined}
    testID={recipesTestIDs.heroImage}
  />
);

const styles = StyleSheet.create({
  image: {
    width: '100%',
  },
});
