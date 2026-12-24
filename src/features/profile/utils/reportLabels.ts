import type { ReportReason } from '#features/profile/domain/report';
import type { TranslationKey } from '#i18n';

/** Keyed by the reason, so a reason the app gains fails to compile until it is labelled. */
export const REPORT_TYPE_LABEL_KEYS: Record<
  ReportReason,
  TranslationKey<'profile'>
> = {
  SPAM: 'reports.reason.spam',
  INAPPROPRIATE_CONTENT: 'reports.reason.inappropriateContent',
  HARASSMENT: 'reports.reason.harassment',
  HATE_SPEECH: 'reports.reason.hateSpeech',
  FAKE_INFORMATION: 'reports.reason.fakeInformation',
  SCAM_FRAUD: 'reports.reason.scamFraud',
  IMPERSONATION: 'reports.reason.impersonation',
  PRIVACY_VIOLATION: 'reports.reason.privacyViolation',
  COPYRIGHT: 'reports.reason.copyright',
  OTHER: 'itemType.OTHER',
};
