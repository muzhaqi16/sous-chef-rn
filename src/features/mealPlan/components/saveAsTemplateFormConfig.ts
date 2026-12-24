import { mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import {
  TEMPLATE_CATEGORIES,
  type TemplateCategory,
} from '#entities/mealPlan/domain/mealPlan';
import type { TemplateCut } from '#features/mealPlan/utils/templateFromPlan';
import { commaTagsRule, parseCommaTags } from '#utils/validation/common';
import { MAX_TEMPLATE_TAGS } from '#domain/entryLimits';

const t = translateIn('mealPlan');

export interface SaveAsTemplateFormValues {
  name: string;
  description: string;
  category: TemplateCategory;
  /** Comma-separated, as typed. */
  tags: string;
}

export const saveAsTemplateSchema: ObjectSchema<SaveAsTemplateFormValues> =
  object({
    name: string()
      .trim()
      .required(() => t('mealTemplateBuilder.nameRequiredMessage')),
    description: string().trim().defined(),
    category: mixed<TemplateCategory>().oneOf(TEMPLATE_CATEGORIES).defined(),
    tags: commaTagsRule(MAX_TEMPLATE_TAGS),
  });

/**
 * The template the form cuts from its plan, from the values its schema trims:
 * a blank description and no tags state none.
 */
export function templateCut({
  name,
  description,
  category,
  tags,
}: SaveAsTemplateFormValues): TemplateCut {
  const tagList = parseCommaTags(tags);
  return {
    name,
    description: description || undefined,
    category,
    tags: tagList.length > 0 ? tagList : undefined,
  };
}
