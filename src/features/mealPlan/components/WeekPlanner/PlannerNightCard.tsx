import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { IconButton } from '#components/atoms/IconButton';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { StatusLine } from '#components/atoms/StatusLine';
import { Text } from '#components/atoms/Text';
import { ListItem } from '#components/molecules/ListItem';
import { fromDateKey } from '#domain/dateKey';
import type { DinnerCandidate } from '#features/mealPlan/domain/dinnerCandidate';
import {
  dinnerReason,
  type DinnerReason,
} from '#features/mealPlan/domain/dinnerScore';
import type {
  PickedDinner,
  WeekNight,
} from '#features/mealPlan/domain/dinnerWeek';
import { useDislikedNames } from '#features/mealPlan/hooks/useDislikedNames';
import { usePlannedRecipe } from '#features/mealPlan/hooks/usePlannedRecipe';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import { formatRating } from '#utils/formatters/number';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { formatWeekdayMonthDay } from '#utils/formatters/date';

interface PlannerNightCardProps {
  night: WeekNight;
  /** Whether the server could not read a recipe's ingredients. */
  isUnchecked: (recipeId: string) => boolean;
  /** Another dinner is being chosen: for this night, or for another. */
  choosing: 'this' | 'other' | null;
  onOpenRecipe: (recipeId: string) => void;
  onSwap: (day: string) => void;
  /** Keeps the dinner's recipe out of the person's suggestions, and swaps it. */
  onNotForMe: (day: string) => void;
  /** Opens the sheet a dinner is picked from by hand. */
  onPick: (day: string) => void;
}

function reasonText(reason: DinnerReason, t: Translate<'mealPlan'>): string {
  switch (reason.kind) {
    case 'usesExpiring':
      return t('labels.usesExpiringSoon', {
        names: reason.itemNames.join(', '),
        count: reason.itemNames.length,
      });
    case 'ownStars':
      return t('weekPlanner.reasonOwnStars', { count: reason.stars });
    case 'cookedAgain':
      return t('weekPlanner.reasonCookedAgain', { count: reason.times });
    case 'inPantry':
      return t('weekPlanner.reasonInPantry');
    case 'saved':
      return t('weekPlanner.reasonSaved');
    case 'wellRated':
      return t('weekPlanner.reasonWellRated');
    case 'new':
      return t('weekPlanner.reasonNew');
  }
}

interface DinnerRowProps {
  day: string;
  onOpenRecipe: (recipeId: string) => void;
}

const ProposedDinner: React.FC<
  DinnerRowProps &
    Pick<PlannerNightCardProps, 'choosing' | 'onSwap' | 'onNotForMe'> & {
      dinner: DinnerCandidate;
      unchecked: boolean;
    }
> = ({
  day,
  dinner,
  unchecked,
  choosing,
  onOpenRecipe,
  onSwap,
  onNotForMe,
}) => {
  const { t } = useTranslation('mealPlan');
  const { recipe, averageRating } = dinner;
  const time = recipe.totalTimeMinutes
    ? t('labels.min', { count: recipe.totalTimeMinutes })
    : null;
  const rating = averageRating === null ? null : formatRating(averageRating);
  const reason = reasonText(dinnerReason(dinner), t);
  const dislikedNames = useDislikedNames(dinner);
  const disliked =
    dislikedNames.length > 0
      ? t('labels.needsDisliked', { names: dislikedNames.join(', ') })
      : null;
  return (
    <ListItem
      title={recipe.name}
      leftElement={<RowThumbnail uri={recipe.imageUrl} />}
      subtitle={
        <>
          {time !== null || rating ? (
            <View style={styles.meta}>
              {time !== null && (
                <Text role="caption" tone="secondary">
                  {time}
                </Text>
              )}
              {!!rating && (
                <>
                  <Icon name="star" size="2xs" tone="warning" />
                  <Text role="caption" tone="secondary">
                    {rating}
                  </Text>
                </>
              )}
            </View>
          ) : null}
          <StatusLine tone="neutral">{reason}</StatusLine>
          {disliked !== null && (
            <StatusLine tone="neutral">{disliked}</StatusLine>
          )}
          {unchecked ? (
            <StatusLine tone="warning">
              {t('weekPlanner.notChecked')}
            </StatusLine>
          ) : null}
        </>
      }
      onPress={() => onOpenRecipe(recipe.id)}
      accessibilityLabel={accessibilityLabelOf(
        recipe.name,
        time,
        rating && t('weekPlanner.rated', { rating }),
        reason,
        disliked,
        unchecked && t('weekPlanner.notChecked'),
      )}
      trailingActions={
        <>
          <IconButton
            name="thumbs-down-outline"
            onPress={() => onNotForMe(day)}
            accessibilityLabel={t('weekPlanner.notForMe', {
              name: recipe.name,
            })}
            disabled={choosing !== null}
            testID={mealPlanTestIDs.plannerNotForMe(day)}
          />
          <IconButton
            name="swap-horizontal"
            onPress={() => onSwap(day)}
            accessibilityLabel={t('weekPlanner.swap', { name: recipe.name })}
            loading={choosing === 'this'}
            disabled={choosing !== null}
            testID={mealPlanTestIDs.plannerSwap(day)}
          />
        </>
      }
    />
  );
};

const HandPickedDinner: React.FC<
  DinnerRowProps & { picked: PickedDinner; onPick: (day: string) => void }
> = ({ day, picked: { meal }, onOpenRecipe, onPick }) => {
  const { t } = useTranslation('mealPlan');
  const recipeId = 'recipeId' in meal ? meal.recipeId : null;
  const { card } = usePlannedRecipe(recipeId);
  const name =
    'customMealName' in meal
      ? meal.customMealName
      : card?.name ?? t('labels.loading');
  return (
    <ListItem
      title={name}
      leftElement={<RowThumbnail uri={card?.imageUrl} />}
      subtitle={
        card?.totalTimeMinutes
          ? t('labels.min', { count: card.totalTimeMinutes })
          : undefined
      }
      onPress={recipeId ? () => onOpenRecipe(recipeId) : undefined}
      accessibilityLabel={recipeId ? undefined : name}
      trailingActions={
        <IconButton
          name="swap-horizontal"
          onPress={() => onPick(day)}
          accessibilityLabel={t('weekPlanner.change', { name })}
          testID={mealPlanTestIDs.plannerSwap(day)}
        />
      }
    />
  );
};

const OpenNight: React.FC<{ day: string; onPick: (day: string) => void }> = ({
  day,
  onPick,
}) => {
  const { t } = useTranslation('mealPlan');
  return (
    <ListItem
      title={t('weekPlanner.pickDinner')}
      subtitle={t('weekPlanner.noneFits')}
      leftIcon="add"
      onPress={() => onPick(day)}
      accessibilityLabel={accessibilityLabelOf(
        t('weekPlanner.pickDinner'),
        formatWeekdayMonthDay(fromDateKey(day)),
        t('weekPlanner.noneFits'),
      )}
      accessibilityHint=""
    />
  );
};

/** One night of a proposed week under its day, with what can be done about it. */
export const PlannerNightCard: React.FC<PlannerNightCardProps> = ({
  night,
  isUnchecked,
  choosing,
  onOpenRecipe,
  onSwap,
  onNotForMe,
  onPick,
}) => {
  const { day } = night;
  return (
    <View style={styles.night} testID={mealPlanTestIDs.plannerNight(day)}>
      <SectionHeader variant="overline">
        {formatWeekdayMonthDay(fromDateKey(day))}
      </SectionHeader>
      <RowCard>
        {night.kind === 'proposed' ? (
          <ProposedDinner
            day={day}
            dinner={night.dinner}
            unchecked={isUnchecked(night.dinner.recipe.id)}
            choosing={choosing}
            onOpenRecipe={onOpenRecipe}
            onSwap={onSwap}
            onNotForMe={onNotForMe}
          />
        ) : night.kind === 'picked' ? (
          <HandPickedDinner
            day={day}
            picked={night.picked}
            onOpenRecipe={onOpenRecipe}
            onPick={onPick}
          />
        ) : (
          <OpenNight day={day} onPick={onPick} />
        )}
      </RowCard>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  night: {
    gap: theme.spacing.xs,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
}));
