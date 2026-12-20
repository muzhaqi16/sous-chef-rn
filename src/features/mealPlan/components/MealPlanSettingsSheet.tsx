import React, { useState } from 'react';
import { SheetHeader } from '#components/templates/SheetHeader';
import { View } from 'react-native';
import { useMoney } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { alertService } from '#services/alertService';
import { StyleSheet } from 'react-native-unistyles';
import { parseISO } from 'date-fns';
import { NutritionSummaryCard } from './NutritionSummaryCard';
import { Icon } from '#components/atoms/Icon';
import { useHeldMealPlan } from '#entities/mealPlan/mealPlanData';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import { useHomeMembers } from '#features/home/hooks/useHomeMembers';
import { useUser, useUsesWithoutAccount } from '#store/useAppStore';
import type { MealPlanPermissions } from '#features/mealPlan/domain/mealPlanPermissions';
import { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import { useMealPlanActions } from '#features/mealPlan/hooks/useMealPlanActions';
import { Text } from '#components/atoms/Text';
import { formatDateRangeWithYear } from '#utils/formatters/date';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Divider } from '#components/atoms/Divider';
import { Sheet } from '#components/templates/Sheet';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { personName } from '#utils/formatters/memberFormatters';
import { useHeldHome } from '#features/home/hooks/useHeldHome';
import { useGeneratedListNames } from './useGeneratedListNames';

interface MealPlanSettingsSheetProps {
  visible: boolean;
  /** The plan it settles; it shows nothing until the device holds it. */
  mealPlanId: string | null;
  /** What the server computes over the plan, read online. */
  figures: MealPlanFigures;
  permissions: MealPlanPermissions;
  onClose: () => void;
  /** Opens the week planner; absent where it is not offered. */
  onPlanDinners?: () => void;
  onDuplicate: () => void;
  onSaveAsTemplate: () => void;
  onDelete: (id: string) => void;
  deleting: boolean;
}

function ActionItem({
  icon,
  label,
  description,
  onPress,
  destructive = false,
  disabled,
}: {
  icon: string;
  label: string;
  description?: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
}) {
  return (
    <AppPressable
      onPress={onPress}
      style={actionStyles.item}
      disabled={disabled}
    >
      <Icon
        name={icon}
        size="md"
        tone={destructive ? 'danger' : 'textPrimary'}
      />
      <View style={actionStyles.content}>
        <Text role="bodyStrong" tone={destructive ? 'danger' : 'primary'}>
          {label}
        </Text>
        {!!description && (
          <Text
            role="caption"
            tone="secondary"
            style={actionStyles.description}
          >
            {description}
          </Text>
        )}
      </View>
      <Icon name="chevron-forward" size="xsPlus" tone="textTertiary" />
    </AppPressable>
  );
}

export const MealPlanSettingsSheet: React.FC<MealPlanSettingsSheetProps> = ({
  visible,
  mealPlanId,
  figures,
  permissions,
  onClose,
  onPlanDinners,
  onDuplicate,
  onSaveAsTemplate,
  onDelete,
  deleting,
}) => {
  const { t } = useTranslation();
  const withoutAccount = useUsesWithoutAccount();
  const money = useMoney();
  const { plan: mealPlan } = useHeldMealPlan(mealPlanId);

  const homeName = useHeldHome(mealPlan?.homeId ?? null)?.name;
  const generatedLists = useGeneratedListNames(figures.generatedListIds);
  // A home's plan names its creator from the home's members; a personal plan's
  // creator is the viewer.
  const members = useHomeMembers(mealPlan?.homeId);
  const viewer = useUser();

  const [showNutrition, setShowNutrition] = useState(false);

  // Nutrition-goal tracking = linking the user's (single) dietary profile to the
  // plan. Linking populates nutritionGoalProgress server-side; the toggle only
  // shows when the user actually has a profile to link.
  const { profile: dietaryProfile } = useDietaryProfile();
  const { updateMealPlan } = useMealPlanActions();
  const isDietaryLinked = !!mealPlan?.dietaryProfileId;

  const handleToggleDietary = () => {
    if (!mealPlan || !dietaryProfile) return;
    const nextLinked = !isDietaryLinked;
    void updateMealPlan(mealPlan.id, {
      dietaryProfileId: nextLinked ? dietaryProfile.id : null,
    });
    if (nextLinked) setShowNutrition(true);
  };

  const handleDelete = () => {
    if (!mealPlan) return;
    alertService.alert(
      t('mealPlanSettings.deleteTitle'),
      t('labels.areYouSureYouWantToDeleteThisCannotBeUndone', {
        name: mealPlan.name,
      }),
      destructiveConfirm(t('labels.delete'), () => {
        onDelete(mealPlan.id);
        onClose();
      }),
    );
  };

  if (!mealPlan) return null;

  const dateRange =
    mealPlan.startsOn && mealPlan.endsOn
      ? formatDateRangeWithYear(
          parseISO(mealPlan.startsOn),
          parseISO(mealPlan.endsOn),
        )
      : null;

  const { creatorId } = mealPlan;
  const creator = mealPlan.homeId
    ? [...members.values()].find(member => member.userId === creatorId)?.user
    : viewer?.id === creatorId
    ? viewer
    : undefined;
  const creatorName = personName(creator);

  // No recorded spend is unknown, not a spend of zero.
  let costLine: string | null = null;
  if (mealPlan.budget != null) {
    costLine =
      figures.actualCost != null
        ? t('mealPlanSettings.budgetSpent', {
            spent: money(figures.actualCost),
            budget: money(mealPlan.budget),
          })
        : t('mealPlanSettings.budgetOnly', {
            budget: money(mealPlan.budget),
          });
  } else if (figures.actualCost != null && figures.actualCost.amount > 0) {
    costLine = t('mealPlanSettings.spentAmount', {
      spent: money(figures.actualCost),
    });
  }

  return (
    <Sheet
      visible={visible}
      onDismiss={onClose}
      snapPoints={['80%']}
      contentContainerStyle={styles.contentContainer}
      style={styles.scrollView}
      header={
        <SheetHeader
          title={t('mealPlanSettings.planSettings')}
          onClose={onClose}
        />
      }
    >
      {/* Plan info */}
      <View style={styles.planInfo}>
        <Text role="heading">{mealPlan.name}</Text>
        {mealPlan.description ? (
          <Text role="caption" tone="secondary">
            {mealPlan.description}
          </Text>
        ) : null}
        {!!dateRange && (
          <Text role="caption" tone="tertiary" style={styles.planDate}>
            {dateRange}
          </Text>
        )}
        {!!homeName && (
          <Text role="caption" tone="tertiary" style={styles.planDate}>
            {t('mealPlanSettings.sharedWith', { name: homeName })}
          </Text>
        )}
        {!!creatorName && (
          <Text role="caption" tone="tertiary" style={styles.planDate}>
            {t('mealPlanSettings.createdBy', { name: creatorName })}
          </Text>
        )}
        {costLine !== null && (
          <Text role="caption" tone="tertiary" style={styles.planDate}>
            {costLine}
          </Text>
        )}
      </View>

      {/* Actions */}
      <View style={styles.section}>
        <SectionHeader variant="overline">
          {t('mealPlanSettings.actionsLabel')}
        </SectionHeader>
        <View>
          {onPlanDinners ? (
            <>
              <ActionItem
                icon="restaurant-outline"
                label={t('weekPlanner.title')}
                description={t('weekPlanner.menuDescription')}
                onPress={() => {
                  onClose();
                  onPlanDinners();
                }}
              />
              <Divider />
            </>
          ) : null}
          {permissions.canSaveAsTemplate ? (
            <>
              <ActionItem
                icon="bookmark-outline"
                label={t('labels.saveAsTemplate')}
                description={t('mealPlanSettings.saveAsTemplateDesc')}
                onPress={() => {
                  onClose();
                  onSaveAsTemplate();
                }}
              />
              <Divider />
            </>
          ) : null}
          {permissions.canDuplicate ? (
            <>
              <ActionItem
                icon="copy-outline"
                label={t('labels.duplicatePlan')}
                description={t('mealPlanSettings.duplicatePlanDesc')}
                onPress={() => {
                  onClose();
                  onDuplicate();
                }}
              />
              {withoutAccount ? null : <Divider />}
            </>
          ) : null}
          {/* The server works out a plan's nutrition. */}
          {withoutAccount ? null : (
            <>
              <ActionItem
                icon="nutrition-outline"
                label={
                  showNutrition
                    ? t('mealPlanSettings.hideNutrition')
                    : t('mealPlanSettings.viewNutrition')
                }
                description={t('mealPlanSettings.viewNutritionDesc')}
                onPress={() => setShowNutrition(prev => !prev)}
              />
              {!!dietaryProfile && (
                <>
                  <Divider />
                  <ActionItem
                    icon="fitness-outline"
                    label={
                      isDietaryLinked
                        ? t('mealPlanSettings.nutritionTrackingOn')
                        : t('labels.trackNutritionGoals')
                    }
                    description={t('mealPlanSettings.trackNutritionDesc')}
                    onPress={handleToggleDietary}
                  />
                </>
              )}
            </>
          )}
        </View>
      </View>

      {/* Nutrition details */}
      {!!showNutrition && !!figures.nutritionSummary && (
        <NutritionSummaryCard
          nutritionSummary={figures.nutritionSummary}
          nutritionGoalProgress={figures.nutritionGoalProgress}
        />
      )}

      {/* Generated shopping lists */}
      {generatedLists.length > 0 && (
        <View style={styles.section}>
          <SectionHeader variant="overline">
            {t('mealPlanSettings.generatedLists')}
          </SectionHeader>
          <View>
            {generatedLists.map(list => (
              <View key={list.id} style={styles.listRow}>
                <Icon name="list-outline" size="xsPlus" tone="textSecondary" />
                <Text role="caption" style={styles.listName}>
                  {list.name}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Danger zone */}
      {permissions.canDelete ? (
        <View style={styles.section}>
          <SectionHeader variant="overline">
            {t('labels.dangerZone')}
          </SectionHeader>
          <View>
            <ActionItem
              icon="trash-outline"
              label={
                deleting
                  ? t('mealPlanSettings.deletingLabel')
                  : t('mealPlanSettings.deletePlanLabel')
              }
              description={t('mealPlanSettings.deletePlanDesc')}
              onPress={handleDelete}
              destructive
              disabled={deleting}
            />
          </View>
        </View>
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  scrollView: {
    flex: 1,
  },
  // Its blocks are titled sections, spaced as a page's are.
  contentContainer: {
    paddingVertical: theme.spacing.md,
    gap: theme.layout.sectionGap,
  },
  planInfo: {
    gap: theme.spacing.xs,
  },
  planDate: {
    marginTop: theme.spacing.xs,
  },
  section: {
    gap: theme.spacing.sm,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
  },
  listName: {
    flex: 1,
  },
}));

const actionStyles = StyleSheet.create(theme => ({
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md,
  },
  content: {
    flex: 1,
  },
  description: {
    marginTop: theme.spacing['2xs'],
  },
}));
