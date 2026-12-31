import type { TranslateFn, TranslationKey } from '#i18n';
import type { ReportedContent } from '#features/profile/domain/report';
import type {
  Submission,
  SubmissionStatus,
} from '#features/profile/domain/submission';
import { REPORT_TYPE_LABEL_KEYS } from '#features/profile/utils/reportLabels';

type Key = TranslationKey<'profile'>;

const SUBJECT_LABEL_KEYS: Record<ReportedContent, Key> = {
  RECIPE: 'reports.about.recipe',
  RECIPE_REVIEW: 'reports.about.recipeReview',
  PROFILE: 'reports.about.profile',
};

/** An outcome reads differently for a report, an edit and a photo. */
type Outcome = 'report' | 'suggestion' | 'photo';

const ACCEPTED_LABEL_KEYS: Record<Outcome, Key> = {
  report: 'reports.status.upheld',
  suggestion: 'reports.status.accepted',
  photo: 'reports.status.approved',
};

const DECLINED_LABEL_KEYS: Record<Outcome, Key> = {
  report: 'reports.status.closed',
  suggestion: 'reports.status.declined',
  photo: 'reports.status.notApproved',
};

function statusLabelKey(
  status: SubmissionStatus,
  outcome: Outcome,
): Key | undefined {
  switch (status) {
    case 'PENDING':
      return 'reports.status.pending';
    case 'IN_REVIEW':
      return 'reports.status.inReview';
    case 'ACCEPTED':
      return ACCEPTED_LABEL_KEYS[outcome];
    case 'DECLINED':
      return DECLINED_LABEL_KEYS[outcome];
    default:
      // The wire can carry a status this build's enum predates.
      return undefined;
  }
}

interface Described {
  kind: Key;
  reason?: Key;
  outcome: Outcome;
}

function describe(submission: Submission): Described {
  switch (submission.kind) {
    case 'report':
      return {
        kind: submission.about
          ? SUBJECT_LABEL_KEYS[submission.about]
          : 'reports.about.user',
        reason: REPORT_TYPE_LABEL_KEYS[submission.reason],
        outcome: 'report',
      };
    case 'itemReport':
      return {
        kind: submission.photoUrl
          ? 'reports.about.photo'
          : 'reports.about.item',
        outcome: 'report',
      };
    case 'suggestion':
      return { kind: 'reports.about.suggestion', outcome: 'suggestion' };
    case 'photo':
      return { kind: 'reports.about.photoUpload', outcome: 'photo' };
  }
}

/** What something sent for review was about, and where it stands, in words. */
export function submissionText(
  submission: Submission,
  t: TranslateFn<'profile'>,
): { about: string; status: string } {
  // The wire can carry a member this build's enum predates, which has no key.
  const labelOf = (key: Key | undefined) =>
    key ? t(key) : t('labels.unknown');
  const { kind, reason, outcome } = describe(submission);
  return {
    about: [t(kind), reason ? labelOf(reason) : null]
      .filter(part => part !== null)
      .join(' · '),
    status: labelOf(statusLabelKey(submission.status, outcome)),
  };
}
