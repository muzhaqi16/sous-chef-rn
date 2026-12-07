import type { ReportedContent, ReportReason } from './report';

/** Where something the person sent for review stands. */
export type SubmissionStatus =
  | 'PENDING'
  | 'IN_REVIEW'
  | 'ACCEPTED'
  | 'DECLINED';

interface Sent {
  readonly id: string;
  readonly sentAt: string;
  readonly status: SubmissionStatus;
  readonly senderNote: string | null;
  readonly reviewNote: string | null;
}

/** A report on a person, or on their profile, recipe or review. */
interface PersonReport extends Sent {
  readonly kind: 'report';
  /** What of theirs it was about; null for the person themselves. */
  readonly about: ReportedContent | null;
  readonly reason: ReportReason;
  /** The recipe, else the person, by name; null when neither has one. */
  readonly subject: string | null;
}

/** A report on an item or its photo, an edit suggested to it, or a photo sent for it. */
interface ItemSubmission extends Sent {
  readonly kind: 'itemReport' | 'suggestion' | 'photo';
  /** The item's name. */
  readonly subject: string;
  /** The photo reported or sent, at a row's size. */
  readonly photoUrl: string | null;
}

/** Something the person sent for review, as their list of reports shows it. */
export type Submission = PersonReport | ItemSubmission;
