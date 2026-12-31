import { mixed, object, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { textUpTo } from '#utils/validation/common';
import {
  REPORT_REASONS,
  type ReportReason,
} from '#features/profile/domain/report';

const t = translateIn('profile');

/** What happened, as the API keeps it. */
const MAX_REPORT_LENGTH = 2000;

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
    description: textUpTo(MAX_REPORT_LENGTH).when('type', {
      is: 'OTHER',
      then: schema => schema.required(() => t('reports.descriptionRequired')),
    }),
  });
