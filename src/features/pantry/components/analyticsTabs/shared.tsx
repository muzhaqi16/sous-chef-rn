import React from 'react';
import { ScrollView } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { StyleSheet, withUnistyles } from 'react-native-unistyles';
import { PlainScrollRefreshControl } from '#components/atoms/themedComponents';
import { AppPressable } from '#components/atoms/AppPressable';
import { Text } from '#components/atoms/Text';
import { AnalyticsSummaryCard as BaseAnalyticsSummaryCard } from '#features/pantry/components/analytics/AnalyticsSummaryCard';
import { EmptyState } from '#components/molecules/EmptyState';
import { NeedsAccountState } from '#components/organisms/NeedsAccountState';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { TrendLineChart as BaseTrendLineChart } from '#features/pantry/components/charts/TrendLineChart';
import { TopItemsBarChart as BaseTopItemsBarChart } from '#features/pantry/components/charts/TopItemsBarChart';
import type { usePantryAnalytics } from '#features/pantry/hooks/usePantryAnalytics';
import type { Translate } from '#i18n/types';
import { isOwnKey } from '#domain/isOwnKey';
import type {
  UsagePurpose,
  UsageSource,
  WasteReason,
} from '#entities/pantryItem/domain/usage';

// Wrapped only so `uniProps` type-checks at the call sites; no static theme
// mapping — every theme read happens via `uniProps={t => ({ … })}`.
export const TrendLineChart = withUnistyles(BaseTrendLineChart);
export const TopItemsBarChart = withUnistyles(BaseTopItemsBarChart);
export const AnalyticsSummaryCard = withUnistyles(BaseAnalyticsSummaryCard);

export type AnalyticsResult = ReturnType<typeof usePantryAnalytics>;

export interface SharedTabProps {
  refreshing: boolean;
  onRefresh: () => void;
}

// The server can send a member newer than this build's codegen; with no copy
// here it reads as unknown, never as the raw member.
const PURPOSE_LABEL_KEYS: Record<UsagePurpose, TranslationKey<'pantry'>> = {
  ADJUSTMENT: 'pantryAnalytics.purposeAdjustment',
  COOKING: 'pantryAnalytics.purposeCooking',
  GENERAL: 'labels.general',
  GIFT: 'usagePurpose.GIFT',
  MEAL_PREP: 'labels.mealPrep',
  RESTOCK: 'pantryAnalytics.purposeRestock',
  SNACK: 'usagePurpose.SNACK',
  TRANSFER: 'usagePurpose.TRANSFER',
  WASTE: 'pantryAnalytics.purposeWaste',
};

const SOURCE_LABEL_KEYS: Record<UsageSource, TranslationKey<'pantry'>> = {
  MANUAL: 'pantryAnalytics.sourceManual',
  RECIPE_AUTO: 'pantryAnalytics.sourceRecipeAuto',
  RECIPE_MANUAL: 'pantryAnalytics.sourceRecipeManual',
  TRANSFER: 'usagePurpose.TRANSFER',
  WASTE: 'pantryAnalytics.purposeWaste',
};

const REASON_LABEL_KEYS: Record<WasteReason, TranslationKey<'pantry'>> = {
  BURNT: 'pantryAnalytics.reasonBurnt',
  COOKING_FAIL: 'labels.cookingFail',
  EXPIRED: 'pantryAnalytics.reasonExpired',
  GAVE_AWAY: 'labels.gaveAway',
  MOLD: 'labels.mold',
  OTHER: 'itemType.OTHER',
  OVERSTOCK: 'labels.overstock',
  PEST: 'labels.pest',
  SPILLED: 'pantryAnalytics.reasonSpilled',
  SPOILED: 'pantryAnalytics.reasonSpoiled',
  TASTE: 'pantryAnalytics.reasonTaste',
  UNKNOWN_LOSS: 'labels.unknownLoss',
};

interface ItemTotal {
  itemId: string;
  count: number;
  valueByCurrency?: readonly { currencyCode: string; amount: number }[];
}

/**
 * One row per item, most first. An item used from stacks in two units comes
 * back as one entry per unit, and `count` is a number of events, so they add.
 */
export function totalsByItem<T extends ItemTotal>(entries: readonly T[]): T[] {
  const merged = new Map<string, T>();
  for (const entry of entries) {
    const held = merged.get(entry.itemId);
    if (!held) {
      merged.set(entry.itemId, entry);
      continue;
    }
    const amounts = new Map<string, number>();
    for (const { currencyCode, amount } of [
      ...(held.valueByCurrency ?? []),
      ...(entry.valueByCurrency ?? []),
    ]) {
      amounts.set(currencyCode, (amounts.get(currencyCode) ?? 0) + amount);
    }
    merged.set(entry.itemId, {
      ...held,
      count: held.count + entry.count,
      ...(held.valueByCurrency || entry.valueByCurrency
        ? {
            valueByCurrency: [...amounts].map(([currencyCode, amount]) => ({
              currencyCode,
              amount,
            })),
          }
        : {}),
    });
  }
  return [...merged.values()].sort((a, b) => b.count - a.count);
}

export function formatPurpose(
  purpose: UsagePurpose,
  t: Translate<'pantry'>,
): string {
  return isOwnKey(PURPOSE_LABEL_KEYS, purpose)
    ? t(PURPOSE_LABEL_KEYS[purpose])
    : t('labels.unknown');
}

export function formatSource(
  source: UsageSource,
  t: Translate<'pantry'>,
): string {
  return isOwnKey(SOURCE_LABEL_KEYS, source)
    ? t(SOURCE_LABEL_KEYS[source])
    : t('labels.unknown');
}

export function formatReason(
  reason: WasteReason,
  t: Translate<'pantry'>,
): string {
  return isOwnKey(REASON_LABEL_KEYS, reason)
    ? t(REASON_LABEL_KEYS[reason])
    : t('labels.unknown');
}

/**
 * Extracted so `styles.useVariants({ active })` runs per instance — calling it
 * inside a `.map` mutates shared style state between iterations.
 */
export const GranularityButton: React.FC<{
  label: string;
  isActive: boolean;
  onPress: () => void;
}> = ({ label, isActive, onPress }) => {
  const variantStyles = styles.useVariants({ active: isActive });
  return (
    <AppPressable
      onPress={onPress}
      style={variantStyles.granularityButton}
      accessibilityState={{ selected: isActive }}
    >
      <Text
        role="label"
        tone={isActive ? undefined : 'secondary'}
        style={isActive ? variantStyles.granularityButtonTextActive : undefined}
      >
        {label}
      </Text>
    </AppPressable>
  );
};

/**
 * Offline with nothing cached for the current filters. One notice per tab, not
 * one per chart, and inside the ScrollView so pull-to-refresh — the retry —
 * stays reachable.
 */
export const OfflineTabState: React.FC<SharedTabProps> = ({
  refreshing,
  onRefresh,
}) => {
  const { t } = useTranslation('pantry');
  const withoutAccount = useUsesWithoutAccount();
  return (
    <ScrollView
      style={styles.tabContent}
      contentContainerStyle={styles.offlineContent}
      refreshControl={
        <PlainScrollRefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
        />
      }
    >
      {withoutAccount ? (
        <NeedsAccountState title={t('pantryAnalytics.needsAccountTitle')} />
      ) : (
        <EmptyState
          icon="cloud-offline-outline"
          title={t('pantryAnalytics.offlineTitle')}
          description={t('pantryAnalytics.offlineDescription')}
          action={{
            label: t('labels.refresh'),
            onPress: onRefresh,
            variant: 'outline',
          }}
        />
      )}
    </ScrollView>
  );
};

export const styles = StyleSheet.create(theme => ({
  tabContent: {
    flex: 1,
  },
  // No lead-in: the screen's `ListWithControls` holds the gap to it.
  tabScrollContent: {
    paddingHorizontal: theme.spacing.md,
    paddingBottom: theme.spacing.xl,
    gap: theme.layout.stackGap,
  },
  // Standalone, not composed with `tabScrollContent`: two `styles.*` on one
  // element breaks the Unistyles v3 proxy.
  offlineContent: {
    padding: theme.spacing.md,
    paddingBottom: theme.spacing.xl,
    flexGrow: 1,
    justifyContent: 'center',
  },
  summaryRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  granularityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  granularityButtons: {
    flexDirection: 'row',
    gap: theme.spacing.xs,
  },
  granularityButton: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radii.full,
    variants: {
      active: {
        true: { backgroundColor: theme.colors.primary },
        false: { backgroundColor: theme.colors.surface },
      },
    },
  },
  granularityButtonTextActive: {
    color: theme.colors.onPrimary,
  },
  periodLegend: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  legendDotSuccess: {
    width: 8,
    height: 8,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.success,
  },
  legendDotPrimary: {
    width: 8,
    height: 8,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.primary,
  },
  legendDotError: {
    width: 8,
    height: 8,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.error,
  },
  periodDataList: {
    gap: theme.spacing.sm,
  },
  periodRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.xs,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  periodLabel: {
    flex: 1,
  },
  periodValues: {
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
  periodValue: {
    minWidth: 40,
  },
  unitBreakdownList: {
    gap: theme.spacing.sm,
  },
  unitBreakdownItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.xs,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
}));
