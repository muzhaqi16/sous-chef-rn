import React, { useState } from 'react';
import { SheetHeader } from '#components/templates/SheetHeader';
import { View } from 'react-native';
import { useMoney } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { StyleSheet } from 'react-native-unistyles';
import { parseISO } from 'date-fns';
import { NutritionSummaryCard } from './NutritionSummaryCard';
import { Icon } from '#components/atoms/Icon';
import { useHeldMealPlan } from '#entities/mealPlan/mealPlanData';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import { useHomeMembers } from '#features/home/hooks/useHomeMembers';
import {
  useIsApiUnavailable,
  useUser,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import type { ViewerMealPlanPermissions } from '#features/mealPlan/hooks/useMealPlanPermissions';
import { useSetNutritionGoals } from '#features/mealPlan/screens/useSetNutritionGoals';
import { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import { useMealPlanActions } from '#features/mealPlan/hooks/useMealPlanActions';
import { Text } from '#components/atoms/Text';
import { formatDateRangeWithYear } from '#utils/formatters/date';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Sheet } from '#components/templates/Sheet';
import { SettingPressRow } from '#components/molecules/SettingPressRow';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { DangerZone } from '#components/organisms/DangerZone';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { personName } from '#utils/formatters/memberFormatters';
import { useHeldHome } from '#features/home/hooks/useHeldHome';
import { useGeneratedListNames } from '#features/mealPlan/hooks/useGeneratedListNames';

interface MealPlanSettingsSheetProps {
  visible: boolean;
  /** The plan it settles; it shows nothing until the device holds it. */
  mealPlanId: string | null;
  /** What the server computes over the plan, read online. */
  figures: MealPlanFigures;
  permissions: ViewerMealPlanPermissions;
  onClose: () => void;
  /** Opens the week planner; absent where it is not offered. */
  onPlanDinners?: () => void;
  onDuplicate: () => void;
  onSaveAsTemplate: () => void;
  onDelete: (id: string) => void;
  deleting: boolean;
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
  const { t } = useTranslation('mealPlan');
  const withoutAccount = useUsesWithoutAccount();
  const money = useMoney();
  const apiUnavailable = useIsApiUnavailable();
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
  const setGoals = useSetNutritionGoals(mealPlan?.dietaryProfileId ?? null);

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

  const notRead = apiUnavailable
    ? t('errors.codes.needsConnection')
    : t('labels.loading');
  /** Why an action can't run: the role it needs, once the role is known. */
  const reasonWithout = (allowed: boolean, needsRole: string) =>
    allowed ? undefined : permissions.known ? needsRole : notRead;
  const nutritionUnread =
    figures.state === 'error' ? t('dataState.errorTitle') : notRead;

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

      <SettingsSection title={t('mealPlanSettings.actionsLabel')}>
        {onPlanDinners ? (
          <SettingPressRow
            icon="restaurant-outline"
            title={t('weekPlanner.title')}
            description={t('weekPlanner.menuDescription')}
            trailingIcon="chevron-forward"
            onPress={() => {
              onClose();
              onPlanDinners();
            }}
          />
        ) : null}
        <SettingPressRow
          icon="bookmark-outline"
          title={t('labels.saveAsTemplate')}
          description={t('mealPlanSettings.saveAsTemplateDesc')}
          disabledReason={reasonWithout(
            permissions.canSaveAsTemplate,
            t('mealPlanSettings.editNeedsRole'),
          )}
          trailingIcon="chevron-forward"
          onPress={() => {
            onClose();
            onSaveAsTemplate();
          }}
        />
        <SettingPressRow
          icon="copy-outline"
          title={t('labels.duplicatePlan')}
          description={t('mealPlanSettings.duplicatePlanDesc')}
          disabledReason={reasonWithout(
            permissions.canDuplicate,
            t('mealPlanSettings.editNeedsRole'),
          )}
          trailingIcon="chevron-forward"
          onPress={() => {
            onClose();
            onDuplicate();
          }}
        />
        {/* The server works out a plan's nutrition. */}
        {withoutAccount ? null : (
          <SettingPressRow
            icon="nutrition-outline"
            title={
              showNutrition
                ? t('mealPlanSettings.hideNutrition')
                : t('mealPlanSettings.viewNutrition')
            }
            description={t('mealPlanSettings.viewNutritionDesc')}
            disabledReason={
              figures.nutritionSummary ? undefined : nutritionUnread
            }
            onPress={() => setShowNutrition(prev => !prev)}
          />
        )}
        {!withoutAccount && !!dietaryProfile && (
          <SettingPressRow
            icon="fitness-outline"
            title={
              isDietaryLinked
                ? t('mealPlanSettings.nutritionTrackingOn')
                : t('labels.trackNutritionGoals')
            }
            description={t('mealPlanSettings.trackNutritionDesc')}
            disabledReason={reasonWithout(
              permissions.canEdit,
              t('mealPlanSettings.editNeedsRole'),
            )}
            onPress={handleToggleDietary}
          />
        )}
      </SettingsSection>

      {/* Nutrition details */}
      {!!showNutrition && !!figures.nutritionSummary && (
        <NutritionSummaryCard
          nutritionSummary={figures.nutritionSummary}
          nutritionGoalProgress={figures.nutritionGoalProgress}
          onSetGoals={
            setGoals
              ? () => {
                  onClose();
                  setGoals();
                }
              : undefined
          }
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

      <DangerZone
        heading="overline"
        description={t('mealPlanSettings.deletePlanDesc')}
        actionLabel={t('mealPlanSettings.deletePlanLabel')}
        disabledReason={reasonWithout(
          permissions.canDelete,
          t('mealPlanSettings.deleteNeedsRole'),
        )}
        loading={deleting}
        onPress={handleDelete}
      />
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
