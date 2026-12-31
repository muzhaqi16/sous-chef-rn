import React from 'react';
import { RowCard } from '#components/atoms/RowCard';
import { useTranslation } from '#i18n';
import { ListItem } from '#components/molecules/ListItem';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import type { BadgeVariant } from '#components/atoms/Badge';
import { commonStyles } from '#styles/commonStyles';
import { rowType } from '#theme/foundations/type';
import { formatShortDate } from '#utils/formatters/date';
import { submissionText } from '#features/profile/utils/submissionText';
import { profileTestIDs } from '#features/profile/testIDs';
import type {
  Submission,
  SubmissionStatus,
} from '#features/profile/domain/submission';

const STATUS_BADGE: Record<SubmissionStatus, BadgeVariant> = {
  PENDING: 'default',
  IN_REVIEW: 'primary',
  ACCEPTED: 'success',
  DECLINED: 'default',
};

interface MyReportRowProps {
  submission: Submission;
}

/**
 * One thing the viewer sent for review, as they see it: what it was about,
 * their note and any reviewer's, when, and where it stands.
 */
export const MyReportRow: React.FC<MyReportRowProps> = ({ submission }) => {
  const { t } = useTranslation('profile');

  const { subject } = submission;
  const photoUrl = submission.kind === 'report' ? null : submission.photoUrl;
  const { about, status } = submissionText(submission, t);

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
          text: status,
          variant: STATUS_BADGE[submission.status],
        }}
      />
    </RowCard>
  );
};
