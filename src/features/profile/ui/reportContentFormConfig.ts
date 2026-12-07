import { mixed, object, string, type ObjectSchema } from 'yup';
import {
  REPORT_REASONS,
  type ReportReason,
} from '#features/profile/domain/report';
import { lazyMessage } from '#utils/validation/common';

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
      .required(lazyMessage('reports.reasonRequired')),
    // The server requires a description only for OTHER.
    description: string()
      .trim()
      .defined()
      .when('type', {
        is: 'OTHER',
        then: schema =>
          schema.required(lazyMessage('reports.descriptionRequired')),
      }),
  });
