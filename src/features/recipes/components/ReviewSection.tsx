import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { Button } from '#components/molecules/Button';
import { StyleSheet } from 'react-native-unistyles';
import { alertService } from '#services/alertService';
import { RatingBreakdown } from './RatingBreakdown';
import { ReviewCard } from './ReviewCard';
import { WriteReviewSheet } from './WriteReviewSheet';
import type {
  RecipeReview,
  ReviewChanges,
} from '#entities/recipe/domain/recipe';
import { Text } from '#components/atoms/Text';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { DataStateView } from '#components/organisms/DataStateView';
import {
  ReportContentSheet,
  type ReportTarget,
} from '#features/profile/ui/ReportContentSheet';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';

interface ReviewSectionProps {
  reviews: readonly RecipeReview[];
  reviewsState: React.ComponentProps<typeof DataStateView>['state'];
  retryReviews: () => void;
  totalReviews: number;
  averageRating: number;
  rating1Count: number;
  rating2Count: number;
  rating3Count: number;
  rating4Count: number;
  rating5Count: number;
  userReview: RecipeReview | null;
  hasReviewed: boolean;
  isOwnRecipe: boolean;
  /** Whether a first review is taken: the API refuses one until it is published. */
  canReview: boolean;
  createReview: (rating: number, comment: string | null) => Promise<void>;
  updateReview: (reviewId: string, changes: ReviewChanges) => Promise<void>;
  deleteReview: (id: string) => Promise<void>;
  toggleHelpful: (reviewId: string, isHelpful: boolean) => Promise<void>;
  hasVotedHelpful: (review: Pick<RecipeReview, 'id'>) => boolean;
  submitting: boolean;
}

export const ReviewSection: React.FC<ReviewSectionProps> = ({
  reviews,
  reviewsState,
  retryReviews,
  totalReviews,
  averageRating,
  rating1Count,
  rating2Count,
  rating3Count,
  rating4Count,
  rating5Count,
  userReview,
  hasReviewed,
  isOwnRecipe,
  canReview,
  createReview,
  updateReview,
  deleteReview,
  toggleHelpful,
  hasVotedHelpful,
  submitting,
}) => {
  const { t } = useTranslation('recipes');
  const [sheetVisible, setSheetVisible] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const reviewRefusal = canReview
    ? undefined
    : t('recipes.reviewOncePublished');
  const reviewsFailed = reviewsState === 'error' || reviewsState === 'offline';

  // Other reviews (excluding user's own)
  const otherReviews = userReview
    ? reviews.filter(r => r.id !== userReview.id)
    : reviews;

  const handleSubmit = async (rating: number, comment: string | null) => {
    if (hasReviewed && userReview) {
      await updateReview(userReview.id, { rating, comment });
    } else {
      await createReview(rating, comment);
    }
  };

  const handleDelete = () => {
    if (!userReview) return;
    alertService.alert(
      t('recipes.deleteReviewTitle'),
      t('recipes.deleteReviewConfirm'),
      destructiveConfirm(t('labels.delete'), () => {
        void deleteReview(userReview.id);
      }),
    );
  };

  if (isOwnRecipe || (!canReview && reviews.length === 0)) return null;

  return (
    <View>
      <SectionHeader variant="title" style={styles.sectionTitle}>
        {t('recipes.reviews')}
      </SectionHeader>
      {/* Rating Breakdown */}
      <RatingBreakdown
        averageRating={averageRating}
        totalReviews={totalReviews}
        rating1Count={rating1Count}
        rating2Count={rating2Count}
        rating3Count={rating3Count}
        rating4Count={rating4Count}
        rating5Count={rating5Count}
      />
      {/* Unread, the viewer's own review would read as never written. */}
      {reviewsFailed ? (
        <DataStateView state={reviewsState} onRetry={retryReviews} />
      ) : hasReviewed && userReview ? (
        <View style={styles.ownReviewSection}>
          <Text role="label" tone="accent" style={styles.ownReviewLabel}>
            {t('recipes.yourReview')}
          </Text>
          <ReviewCard
            review={userReview}
            isOwn
            hasVotedHelpful={false}
            onToggleHelpful={() => {}}
            onEdit={() => setSheetVisible(true)}
            onDelete={handleDelete}
          />
        </View>
      ) : (
        <View style={styles.writeSection}>
          <Button
            variant="outline"
            icon="create-outline"
            title={t('recipes.writeReview')}
            onPress={() => setSheetVisible(true)}
            disabled={!canReview}
            accessibilityLabel={accessibilityLabelOf(
              t('recipes.writeReview'),
              reviewRefusal,
            )}
          />
          {reviewRefusal ? (
            <Text role="caption" tone="secondary" align="center">
              {reviewRefusal}
            </Text>
          ) : null}
        </View>
      )}
      {/* Other reviews */}
      {otherReviews.length > 0 && (
        <View style={styles.reviewsList}>
          {otherReviews.map(review => (
            <ReviewCard
              key={review.id}
              review={review}
              isOwn={false}
              hasVotedHelpful={hasVotedHelpful(review)}
              onToggleHelpful={() =>
                toggleHelpful(review.id, !hasVotedHelpful(review))
              }
              onReport={authorId =>
                setReportTarget({
                  reportedUserId: authorId,
                  contentType: 'RECIPE_REVIEW',
                  contentId: review.id,
                })
              }
            />
          ))}
        </View>
      )}
      {totalReviews === 0 && !hasReviewed && !reviewsFailed && (
        <Text
          role="caption"
          tone="secondary"
          align="center"
          style={styles.emptyMessage}
        >
          {t('recipes.noReviews')}
        </Text>
      )}
      {/* Write/Edit Review Sheet */}
      <WriteReviewSheet
        visible={sheetVisible}
        existingReview={userReview}
        onSubmit={handleSubmit}
        onClose={() => setSheetVisible(false)}
        submitting={submitting}
      />
      <ReportContentSheet
        visible={reportTarget !== null}
        target={reportTarget}
        onDismiss={() => setReportTarget(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  sectionTitle: {
    marginBottom: theme.spacing.md,
  },
  ownReviewSection: {
    marginTop: theme.spacing.md,
  },
  ownReviewLabel: {
    marginBottom: theme.spacing.xs,
  },
  writeSection: {
    marginTop: theme.spacing.md,
    gap: theme.spacing.xs,
  },
  reviewsList: {
    marginTop: theme.spacing.sm,
  },
  emptyMessage: {
    marginTop: theme.spacing.md,
    fontStyle: 'italic',
  },
}));
