import { useTranslation } from '#i18n';
import { formatCountryName } from '#utils/formatters/region';
import { useHeldCaptureId } from '#features/recipes/store/recipeCaptureStore';
import {
  CAPTURE_WARNING_KEY,
  MEASUREMENT_BASIS_KEY,
} from '#features/recipes/utils/recipeCaptureOutcome';
import { useFinishedCapture } from './useFinishedCapture';

/** A catalog item the capture proposed for a line it did not link. */
export interface CaptureCandidate {
  itemId: string;
  name: string;
}

/**
 * What a captured recipe's capture can still tell about it, while held: how
 * its measures were read, what the read warned of, and the items proposed for
 * each line it did not link, found by the line as written.
 */
export function useCaptureReview(recipeId: string | undefined) {
  const { t } = useTranslation('recipes');
  const { capture } = useFinishedCapture(useHeldCaptureId(recipeId));
  if (!capture) return { review: null };

  const region = capture.measurementRegion;
  const measures = region
    ? [
        t(MEASUREMENT_BASIS_KEY[region.basis], {
          region:
            region.basis === 'DEFAULT'
              ? region.region
              : formatCountryName(region.region, t),
        }),
      ]
    : [];
  const warnings = [
    ...new Set(capture.warnings.map(warning => warning.code)),
  ].map(code => t(CAPTURE_WARNING_KEY[code]));

  const candidatesFor = (
    originalText: string | null | undefined,
  ): CaptureCandidate[] => {
    if (!originalText) return [];
    const line = capture.draft?.lines.find(
      entry => entry.originalText === originalText,
    );
    if (!line || line.item) return [];
    return line.candidates.map(candidate => ({
      itemId: candidate.item.id,
      name: candidate.item.name,
    }));
  };

  return {
    review: {
      /** How its measures were read, then what the read warned of. */
      notes: [...measures, ...warnings],
      candidatesFor,
      /** How many of the recipe's lines still wait for one of their items. */
      unmatchedIn: (
        ingredients: readonly {
          originalText?: string | null;
          item?: { id: string } | null;
        }[],
      ): number =>
        ingredients.filter(
          ({ item, originalText }) =>
            !item && candidatesFor(originalText).length > 0,
        ).length,
    },
  };
}
