import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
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
  comment: string().trim().defined(),
});
