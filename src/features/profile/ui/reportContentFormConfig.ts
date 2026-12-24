import { mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import {
  REPORT_REASONS,
  type ReportReason,
} from '#features/profile/domain/report';

const t = translateIn('profile');

export interface ReportContentFormValues {
  /** Null until a reason is picked. */
  type: ReportReason | null;
  description: string;
}

export const reportContentDefaults: ReportContentFormValues = {
  type: null,
  description: '',
};

export const reportContentSchema: ObjectSchema<ReportContentFormValues> =
  object({
    type: mixed<ReportReason>()
      .oneOf(REPORT_REASONS)
      .required(() => t('reports.reasonRequired')),
    // The server requires a description only for OTHER.
    description: string()
      .trim()
      .defined()
      .when('type', {
        is: 'OTHER',
        then: schema => schema.required(() => t('reports.descriptionRequired')),
      }),
  });
