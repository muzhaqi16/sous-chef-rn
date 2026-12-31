import { mixed, object, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import {
  TEMPLATE_CATEGORIES,
  type TemplateCategory,
} from '#entities/mealPlan/domain/mealPlan';
import type { TemplateCut } from '#features/mealPlan/utils/templateFromPlan';
import {
  MAX_PLAN_NAME_LENGTH,
  MAX_PLAN_TEXT_LENGTH,
} from '#features/mealPlan/domain/planLimits';
import {
  commaTagsRule,
  parseCommaTags,
  textUpTo,
} from '#utils/validation/common';
import { MAX_TEMPLATE_TAGS } from '#domain/entryLimits';

const t = translateIn('mealPlan');

export interface SaveAsTemplateFormValues {
  name: string;
  description: string;
  category: TemplateCategory;
  /** Comma-separated, as typed. */
  tags: string;
}

/** A weekly template named after its plan, where the plan has a name. */
export const saveAsTemplateDefaults = (
  planName: string | undefined,
): SaveAsTemplateFormValues => ({
  name: planName
    ? t('saveAsTemplate.templateNameSuffix', { name: planName })
    : '',
  description: '',
  category: 'WEEKLY',
  tags: '',
});

export const saveAsTemplateSchema: ObjectSchema<SaveAsTemplateFormValues> =
  object({
    name: textUpTo(MAX_PLAN_NAME_LENGTH).required(() =>
      t('mealTemplateBuilder.nameRequiredMessage'),
    ),
    description: textUpTo(MAX_PLAN_TEXT_LENGTH),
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
