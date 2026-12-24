import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslationKey } from '#i18n';
import { useDataState } from '#hooks/app/useDataState';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import type { AnalyticsRange } from '#features/pantry/domain/analytics';
import { usePantryAnalytics } from '#features/pantry/hooks/usePantryAnalytics';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { ModeTabs } from '#components/molecules/ModeTabs';
import { DateRangeFilter } from '#features/pantry/components/analytics/DateRangeFilter';
import { ListWithControls } from '#components/templates/ListWithControls';
import type { StaticScreenProps } from '@react-navigation/native';
import { UsageTab } from '#features/pantry/components/analyticsTabs/UsageTab';
import { WasteTab } from '#features/pantry/components/analyticsTabs/WasteTab';
import { LedgerTab } from '#features/pantry/components/analyticsTabs/LedgerTab';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { SubScreen } from '#components/templates/SubScreen';

type PantryAnalyticsProps = StaticScreenProps<{
  /** The pantry the app is on when none is named, as from a notification. */
  pantryId?: string;
  /** The range it opens on. */
  dateRange?: AnalyticsRange;
}>;

type AnalyticsTab = 'usage' | 'waste' | 'ledger';

const ANALYTICS_TABS: readonly AnalyticsTab[] = ['usage', 'waste', 'ledger'];

const TAB_LABEL_KEYS: Record<AnalyticsTab, TranslationKey<'pantry'>> = {
  usage: 'labels.usage',
  waste: 'pantryAnalytics.tabWaste',
  ledger: 'pantryAnalytics.tabLedger',
};

export const PantryAnalytics: React.FC<PantryAnalyticsProps> = ({ route }) => {
  useScreenTransition('PantryAnalytics');
  const { t } = useTranslation('pantry');
  const { dateRange: openedOn } = route.params;
  const current = useCurrentPantry();
  const pantryId = route.params.pantryId ?? current.pantry?.id;
  const noPantry = current.noPantry || current.homeCount === 0;
  const pantryState = useDataState({
    loading: current.pantryLoading && !noPantry,
    hasResult: !!pantryId,
    isEmpty: false,
    skipped: noPantry,
  });

  const {
    usageData,
    wasteData,
    ledgerData,
    usageLoading,
    wasteLoading,
    ledgerLoading,
    usageFailed,
    wasteFailed,
    ledgerFailed,
    usageOffline,
    wasteOffline,
    ledgerOffline,
    dateRange,
    setDateRange,
    ledgerGranularity,
    setLedgerGranularity,
    refetch,
  } = usePantryAnalytics({
    pantryId,
    initialDateRange: openedOn,
  });

  const { refreshing, onRefresh } = usePullToRefresh(refetch);
  const [tab, setTab] = useState<AnalyticsTab>('usage');

  const renderScene = () => {
    switch (tab) {
      case 'usage':
        return (
          <UsageTab
            usageData={usageData}
            usageLoading={usageLoading}
            usageFailed={usageFailed}
            usageOffline={usageOffline}
            refreshing={refreshing}
            onRefresh={onRefresh}
          />
        );
      case 'waste':
        return (
          <WasteTab
            wasteData={wasteData}
            wasteLoading={wasteLoading}
            wasteFailed={wasteFailed}
            wasteOffline={wasteOffline}
            refreshing={refreshing}
            onRefresh={onRefresh}
          />
        );
      case 'ledger':
        return (
          <LedgerTab
            ledgerData={ledgerData}
            ledgerLoading={ledgerLoading}
            ledgerFailed={ledgerFailed}
            ledgerOffline={ledgerOffline}
            ledgerGranularity={ledgerGranularity}
            setLedgerGranularity={setLedgerGranularity}
            refreshing={refreshing}
            onRefresh={onRefresh}
          />
        );
    }
  };

  return (
    <SubScreen
      title={t('pantryAnalytics.title')}
      // Every tab scene is a scrollable insetting its own content; a page
      // gutter would clip it and double the inset.
      scroll="list"
      gutter="none"
      state={{
        value: pantryState,
        onRetry: () => {
          void current.retry();
        },
        empty: {
          icon: 'basket-outline',
          title: t('pantryScreen.noPantriesTitle'),
          description: t('pantryScreen.noPantriesDescription'),
        },
      }}
    >
      <ListWithControls
        controls={
          <>
            <DateRangeFilter
              selected={dateRange}
              days={typeof openedOn === 'object' ? openedOn : undefined}
              onSelect={setDateRange}
            />
            <ModeTabs
              options={ANALYTICS_TABS}
              value={tab}
              onChange={setTab}
              formatLabel={value => t(TAB_LABEL_KEYS[value])}
            />
          </>
        }
      >
        <View style={styles.scene}>{renderScene()}</View>
      </ListWithControls>
    </SubScreen>
  );
};

const styles = StyleSheet.create({
  scene: {
    flex: 1,
  },
});
