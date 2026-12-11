/** Why a person is reported; OTHER needs a description saying what happened. */
export type ReportReason =
  | 'COPYRIGHT'
  | 'FAKE_INFORMATION'
  | 'HARASSMENT'
  | 'HATE_SPEECH'
  | 'IMPERSONATION'
  | 'INAPPROPRIATE_CONTENT'
  | 'OTHER'
  | 'PRIVACY_VIOLATION'
  | 'SCAM_FRAUD'
  | 'SPAM';

/** Every reason, in the order the form offers them. */
export const REPORT_REASONS: readonly ReportReason[] = [
  'SPAM',
  'INAPPROPRIATE_CONTENT',
  'HARASSMENT',
  'HATE_SPEECH',
  'FAKE_INFORMATION',
  'SCAM_FRAUD',
  'IMPERSONATION',
  'PRIVACY_VIOLATION',
  'COPYRIGHT',
  'OTHER',
];

/** What a report is about besides the person: their profile, a recipe or a review. */
export type ReportedContent = 'PROFILE' | 'RECIPE' | 'RECIPE_REVIEW';

/** A report as it is sent: who, and with both content fields, which of their content. */
export interface Report {
  readonly reportedUserId: string;
  readonly contentType?: ReportedContent | null;
  readonly contentId?: string | null;
  readonly type: ReportReason;
  readonly description?: string | null;
}
