import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import {
  useIsFocused,
  useNavigationState,
  type StaticScreenProps,
} from '@react-navigation/native';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { EmptyState } from '#components/molecules/EmptyState';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { SwipeRowList } from '#components/organisms/SwipeRowList';
import { Screen } from '#components/templates/Screen';
import { ScannedProductRow } from '#features/barcode/components/ScannedProductRow';
import { useScannedRows } from '#features/barcode/components/useScannedRows';
import {
  useSaveScanList,
  type SavedScans,
} from '#features/barcode/hooks/useSaveScanList';
import { useScanHomeId } from '#features/barcode/hooks/useScanHomeId';
import { useScanLookups } from '#features/barcode/hooks/useScanLookups';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { StorageStateControl } from '#features/catalog/ui/StorageStateControl';
import {
  isNamed,
  needsName,
  scanTotals,
  type ListedProduct,
} from '#features/pantry/domain/scanList';
import { useScanList } from '#features/pantry/hooks/useScanList';
import { useRestrictionsInPlay } from '#features/profile/hooks/useRestrictionsInPlay';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useSetPendingPantryScrollToTop } from '#store/useAppStore';

type Section = 'needsName' | 'refused' | 'scanned';

/** What needs an answer first; the rest in the order scanned. */
const SECTIONS: readonly Section[] = ['needsName', 'refused', 'scanned'];

const sectionOf = (row: ListedProduct): Section => {
  if (needsName(row)) return 'needsName';
  return row.refusal ? 'refused' : 'scanned';
};

const keyOf = (row: ListedProduct) => row.id;

/**
 * Everything scanned for a pantry, to check once before any of it is saved. It
 * follows the camera, or opens from the pantry on a list left for later.
 */
export const ScanReviewScreen: React.FC<
  StaticScreenProps<{ pantryId: string }>
> = ({ route }) => {
  const { pantryId } = route.params;
  const { t } = useTranslation('barcode');
  const { goBack, toBarcode, toPantryMain, toScanReview } = useAppNavigation();
  const cameraIsBeneath = useNavigationState(state => state.index > 0);
  const setPendingPantryScrollToTop = useSetPendingPantryScrollToTop();
  const restrictionsInPlay = useRestrictionsInPlay(useScanHomeId(undefined));

  const list = useScanList(pantryId);
  // The camera opened over it looks up for itself.
  const lookups = useScanLookups(useIsFocused() ? pantryId : undefined);
  const { rowProps, open, sheets } = useScannedRows(pantryId, list, lookups);
  const save = useSaveScanList(pantryId);

  const { packages } = scanTotals(list.rows);
  const rows = SECTIONS.flatMap(section =>
    list.rows.filter(row => sectionOf(row) === section),
  );
  const firstOf = new Map(
    SECTIONS.map(section => [
      section,
      rows.find(row => sectionOf(row) === section)?.id,
    ]),
  );
  const isSplit = rows.some(row => sectionOf(row) !== 'scanned');
  const headingOf = (row: ListedProduct): string | undefined => {
    const section = sectionOf(row);
    if (!isSplit || firstOf.get(section) !== row.id) return undefined;
    switch (section) {
      case 'needsName':
        return t('scanList.needsName');
      case 'refused':
        return t('scanList.notSaved');
      case 'scanned':
        return t('scanList.scanned');
    }
  };

  const scanMore = () => {
    if (cameraIsBeneath) goBack();
    else toBarcode({ source: 'pantry', pantryId });
  };

  const discard = () =>
    alertService.alert(
      t('scanList.discardTitle'),
      t('scanList.discardBody', { count: packages }),
      destructiveConfirm(t('labels.discard'), () => {
        Telemetry.trackEvent('scan_list_discarded', { packages });
        list.discard();
        toPantryMain();
      }),
    );

  /** One message for the list; a product saved by itself gets any add's own. */
  const tell = ({ saved, left, refused }: SavedScans) => {
    if (saved > 1 || left > 0) {
      const unnamed = list.rows.filter(needsName).length;
      const others = left - unnamed;
      const detail = [
        unnamed > 0 && t('scanList.stillNeedsName', { count: unnamed }),
        others > 0 && t('scanList.stillWaiting', { count: others }),
      ]
        .filter(Boolean)
        .join(' · ');
      toastService.success(
        t('scanList.saved', { count: saved }),
        detail ? { detail } : undefined,
      );
    }
    void refused.then(count => {
      if (count === 0) return;
      toastService.warning(t('scanList.refused', { count }), {
        action: {
          label: t('scanList.review'),
          onPress: () => toScanReview({ pantryId }),
        },
      });
    });
  };

  // The adds run on without the screen: their rows are in the pantry now.
  const handleSave = async () => {
    const outcome = await save();
    const [unsaved] = rows.filter(row => !isNamed(row));
    if (outcome.saved === 0) {
      if (unsaved) open(unsaved.id);
      return;
    }
    tell(outcome);
    setPendingPantryScrollToTop(true);
    toPantryMain();
  };

  const scanMoreAction: HeaderAction = {
    icon: 'barcode-outline',
    accessibilityLabel: t('scanList.scanMore'),
    onPress: scanMore,
    testID: barcodeTestIDs.scanMore,
  };
  const menu: HeaderAction = {
    icon: 'ellipsis-horizontal',
    accessibilityLabel: t('labels.moreOptions'),
    menu: [
      {
        icon: 'trash-outline',
        label: t('scanList.discard'),
        onPress: discard,
        destructive: true,
        disabled: rows.length === 0,
      },
    ],
    testID: barcodeTestIDs.scanReviewMenu,
  };

  const ready = scanTotals(rows.filter(isNamed)).packages;
  return (
    <Screen
      header={{
        title: t('scanList.title'),
        ...(cameraIsBeneath ? { back: goBack } : { close: goBack }),
        actions: cameraIsBeneath ? [menu] : [scanMoreAction, menu],
      }}
      scroll="list"
      // The list starts the page; its content takes the lead-in.
      leadIn={false}
      footer={
        rows.length > 0 ? (
          <Button
            icon="add-circle-outline"
            onPress={() => {
              void handleSave();
            }}
            testID={barcodeTestIDs.scanSave}
          >
            {ready > 0
              ? t('scanList.add', { count: ready })
              : t('addItemSheet.addToPantry')}
          </Button>
        ) : undefined
      }
      testID={barcodeTestIDs.scanReviewScreen}
    >
      {rows.length > 0 ? (
        <SwipeRowList
          name="ScanReview"
          rows={rows}
          keyOf={keyOf}
          headingOf={headingOf}
          belowControls={false}
          takesInput
          header={
            <View style={styles.place}>
              <StorageStateControl
                label={t('scanList.keptIn')}
                offersUsual
                value={list.storageState}
                onChange={list.keepIn}
                testID={barcodeTestIDs.scanListPlace}
              />
            </View>
          }
          footer={
            restrictionsInPlay === false ? undefined : (
              <Text role="caption" tone="secondary">
                {t('dietaryAlerts.checkLabel')}
              </Text>
            )
          }
          renderRow={(row, { onRemove }) => {
            const props = rowProps(row);
            return (
              <ScannedProductRow
                {...props}
                onTakeOut={name => onRemove(() => props.onTakeOut(name))}
              />
            );
          }}
        />
      ) : (
        <EmptyState
          icon="barcode-outline"
          title={t('scanList.emptyTitle')}
          description={t('scanList.emptyBody')}
          action={{ label: t('labels.scanBarcode'), onPress: scanMore }}
        />
      )}
      {sheets}
    </Screen>
  );
};

const styles = StyleSheet.create(theme => ({
  place: {
    paddingBottom: theme.layout.stackGap,
  },
}));
