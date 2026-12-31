import { object, type ObjectSchema } from 'yup';
import { MAX_REVIEW_LENGTH } from '#features/recipes/domain/recipeLimits';
import { translateIn } from '#i18n';
import { textUpTo } from '#utils/validation/common';
import { number } from '#utils/validation/number';

const t = translateIn('recipes');

export interface ReviewFormValues {
  /** 0 until a star is picked. */
  rating: number;
  comment: string;
}

export const reviewSchema: ObjectSchema<ReviewFormValues> = object({
  rating: number()
    .defined()
    .min(1, () => t('recipes.ratingRequired')),
  comment: textUpTo(MAX_REVIEW_LENGTH),
});
