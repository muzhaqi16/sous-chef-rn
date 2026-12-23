import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Controller, useController, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { StarRatingInput } from './StarRatingInput';
import { Text } from '#components/atoms/Text';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import { useOpening } from '#hooks/ui/useOpening';
import { reportValidationErrors } from '#utils/validation/common';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { reviewSchema, type ReviewFormValues } from './reviewFormConfig';
import type { RecipeReview } from '#entities/recipe/domain/recipe';

/** The person's own review, which the form edits. */
type ExistingReview = Pick<RecipeReview, 'rating' | 'comment'>;

interface WriteReviewSheetProps {
  visible: boolean;
  existingReview: ExistingReview | null;
  onSubmit: (rating: number, comment?: string) => Promise<void>;
  onClose: () => void;
  submitting: boolean;
}

type ReviewFormProps = Omit<WriteReviewSheetProps, 'visible'>;

/**
 * One opening, seeded from the review as it stood then: a later change to it
 * does not overwrite what is being typed.
 */
const ReviewForm: React.FC<ReviewFormProps> = ({
  existingReview,
  onSubmit,
  onClose,
  submitting,
}) => {
  const { t } = useTranslation('recipes');

  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<ReviewFormValues>({
    resolver: yupResolver(reviewSchema),
    defaultValues: {
      rating: existingReview?.rating ?? 0,
      comment: existingReview?.comment ?? '',
    },
  });
  useSheetUnsavedInput(isDirty);
  const { field: rating, fieldState: ratingState } = useController({
    control,
    name: 'rating',
  });

  const { labelProps, inputProps } = useLabelledField({
    label: t('recipes.commentOptional'),
  });

  const submit = handleSubmit(async ({ rating: stars, comment }) => {
    await onSubmit(stars, comment || undefined);
    onClose();
  }, reportValidationErrors);

  const isEditing = !!existingReview;

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={isEditing ? t('recipes.editReview') : t('recipes.writeReview')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void submit();
            },
            accessibilityLabel: isEditing
              ? t('recipes.updateReview')
              : t('recipes.submitReview'),
            loading: submitting,
          }}
        />
      </SheetHeaderSlot>

      {/* Rating */}
      <View style={styles.ratingSection}>
        <Text role="label" tone="secondary">
          {t('recipes.rating')}
        </Text>
        <StarRatingInput
          value={rating.value}
          onChange={rating.onChange}
          size="lg"
          disabled={submitting}
        />
        {ratingState.error ? (
          <Text role="error" tone="error">
            {ratingState.error.message}
          </Text>
        ) : null}
      </View>

      {/* Comment */}
      <View style={styles.commentSection}>
        <Text role="label" tone="secondary" {...labelProps}>
          {t('recipes.commentOptional')}
        </Text>
        <Controller
          control={control}
          name="comment"
          render={({ field }) => (
            <ThemedTextInput
              {...inputProps}
              ref={field.ref}
              defaultValue={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              placeholder={t('recipes.reviewPlaceholder')}
              multiline
              numberOfLines={4}
              style={styles.textInput}
              editable={!submitting}
            />
          )}
        />
      </View>
    </>
  );
};

/** Writes the person's review of a recipe, or edits the one they wrote. */
export const WriteReviewSheet: React.FC<WriteReviewSheetProps> = ({
  visible,
  ...form
}) => {
  const opening = useOpening(visible, form.existingReview);

  return (
    <Sheet
      headerFromContent
      visible={visible}
      onDismiss={form.onClose}
      snapPoints={['55%']}
      contentContainerStyle={styles.content}
    >
      {opening ? (
        <ReviewForm
          key={opening.id}
          {...form}
          existingReview={opening.payload ?? null}
        />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    paddingVertical: theme.spacing.lg,
  },
  ratingSection: {
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  commentSection: {
    gap: theme.spacing.sm,
  },
  textInput: {
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    padding: theme.spacing.md,
    ...theme.type.body,
    color: theme.colors.textPrimary,
    minHeight: 100,
    textAlignVertical: 'top',
  },
}));
