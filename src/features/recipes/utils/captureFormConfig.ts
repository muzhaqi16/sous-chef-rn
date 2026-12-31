import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import type { CaptureRequest } from '#features/recipes/domain/capture';
import { httpUrl } from './recipeFormConfig';

const t = translateIn('recipes');

export type CaptureSheetKind = 'link' | 'text';

export interface CaptureFormValues {
  url: string;
  text: string;
  sourceUrl: string;
}

/** What the schema reads beyond the form: which field the sheet shows. */
export interface CaptureFormContext {
  kind: CaptureSheetKind;
}

export const captureFormDefaults: CaptureFormValues = {
  url: '',
  text: '',
  sourceUrl: '',
};

const shows = (
  options: { context?: Partial<CaptureFormContext> },
  kind: CaptureSheetKind,
) => options.context?.kind === kind;

// Only the field the sheet shows is needed; the other may hold what was typed
// before switching.
export const captureFormSchema: ObjectSchema<CaptureFormValues> = object({
  url: httpUrl('recipes.captureLinkInvalid').test(
    'shownNeeded',
    () => t('recipes.captureLinkRequired'),
    (value, { options }) => !shows(options, 'link') || value.trim() !== '',
  ),
  text: string()
    .defined()
    .trim()
    .test(
      'shownNeeded',
      () => t('recipes.captureTextRequired'),
      (value, { options }) => !shows(options, 'text') || value !== '',
    ),
  sourceUrl: httpUrl('recipes.captureLinkInvalid'),
});

/** What the sheet sends: the field it shows, and for text the post it came from. */
export const captureRequestOf = (
  kind: CaptureSheetKind,
  { url, text, sourceUrl }: CaptureFormValues,
): CaptureRequest =>
  kind === 'link'
    ? { source: 'url', url }
    : { source: 'text', text, ...(sourceUrl ? { sourceUrl } : {}) };
