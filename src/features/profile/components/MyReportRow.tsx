import React from 'react';
import { RowCard } from '#components/atoms/RowCard';
import { useTranslation, type TranslationKey } from '#i18n';
import { ListItem } from '#components/molecules/ListItem';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import type { BadgeVariant } from '#components/atoms/Badge';
import { commonStyles } from '#styles/commonStyles';
import { rowType } from '#theme/foundations/type';
import { formatShortDate } from '#utils/formatters/date';
import { REPORT_TYPE_LABEL_KEYS } from '#features/profile/utils/reportLabels';
import { profileTestIDs } from '#features/profile/testIDs';
import type { ReportedContent } from '#features/profile/domain/report';
import type {
  Submission,
  SubmissionStatus,
} from '#features/profile/domain/submission';

const SUBJECT_LABEL_KEYS: Record<ReportedContent, TranslationKey<'profile'>> = {
  RECIPE: 'reports.about.recipe',
  RECIPE_REVIEW: 'reports.about.recipeReview',
  PROFILE: 'reports.about.profile',
};

/** An outcome reads differently for a report, an edit and a photo. */
type Outcome = 'report' | 'suggestion' | 'photo';

const ACCEPTED_LABEL_KEYS: Record<Outcome, TranslationKey<'profile'>> = {
  report: 'reports.status.upheld',
  suggestion: 'reports.status.accepted',
  photo: 'reports.status.approved',
};

const DECLINED_LABEL_KEYS: Record<Outcome, TranslationKey<'profile'>> = {
  report: 'reports.status.closed',
  suggestion: 'reports.status.declined',
  photo: 'reports.status.notApproved',
};

const STATUS_BADGE: Record<SubmissionStatus, BadgeVariant> = {
  PENDING: 'default',
  IN_REVIEW: 'primary',
  ACCEPTED: 'success',
  DECLINED: 'default',
};

function statusLabelKey(
  status: SubmissionStatus,
  outcome: Outcome,
): TranslationKey<'profile'> | undefined {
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
  kind: TranslationKey<'profile'>;
  reason?: TranslationKey<'profile'>;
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

interface MyReportRowProps {
  submission: Submission;
}

/**
 * One thing the viewer sent for review, as they see it: what it was about,
 * their note and any reviewer's, when, and where it stands.
 */
export const MyReportRow: React.FC<MyReportRowProps> = ({ submission }) => {
  const { t } = useTranslation('profile');

  // The wire can carry a member this build's enum predates, which has no key.
  const labelOf = (key: TranslationKey<'profile'> | undefined) =>
    key ? t(key) : t('labels.unknown');
  const { kind, reason, outcome } = describe(submission);
  const { subject } = submission;
  const photoUrl = submission.kind === 'report' ? null : submission.photoUrl;
  const about = [t(kind), reason ? labelOf(reason) : null]
    .filter(part => part !== null)
    .join(' · ');

  return (
    <RowCard testID={profileTestIDs.reportRow(submission.id)}>
      <ListItem
        title={subject ?? about}
        leftElement={<RowThumbnail uri={photoUrl} />}
        subtitle={
          <>
            {subject ? (
              <Text role={rowType.subtitle} tone="secondary">
                {about}
              </Text>
            ) : null}
            {submission.senderNote ? (
              <Text
                role={rowType.subtitle}
                tone="secondary"
                numberOfLines={2}
                style={commonStyles.rowTextGap}
              >
                {submission.senderNote}
              </Text>
            ) : null}
            {submission.reviewNote ? (
              <Text
                role={rowType.subtitle}
                tone="secondary"
                style={commonStyles.rowTextGap}
              >
                {t('reports.reviewNote', { note: submission.reviewNote })}
              </Text>
            ) : null}
            <Text
              role={rowType.subtitle}
              tone="tertiary"
              style={commonStyles.rowTextGap}
            >
              {t('reports.sentOn', {
                date: formatShortDate(new Date(submission.sentAt)),
              })}
            </Text>
          </>
        }
        badge={{
          text: labelOf(statusLabelKey(submission.status, outcome)),
          variant: STATUS_BADGE[submission.status],
        }}
      />
    </RowCard>
  );
};
