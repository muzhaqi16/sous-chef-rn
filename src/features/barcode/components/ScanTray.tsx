import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { useTranslation } from '#i18n';
import { commonStyles } from '#styles/commonStyles';
import { motion } from '#theme/motion';
import { ScannedProductRow } from './ScannedProductRow';

interface ScanTrayProps {
  /** The package read last; null once it is taken out. */
  last: Omit<React.ComponentProps<typeof ScannedProductRow>, 'atCamera'> | null;
  totals: { products: number; packages: number };
  /** Packages read since the camera opened. */
  reads: number;
  onDone: () => void;
}

/**
 * What has been scanned, under the camera: the last package, whose count can be
 * put right on the spot, and how many are in.
 */
export const ScanTray: React.FC<ScanTrayProps> = ({
  last,
  totals,
  reads,
  onDone,
}) => {
  const { t } = useTranslation('barcode');
  const { bottom } = useSafeAreaInsets();
  // Each reading lights the row for a moment: vibration may be off.
  const [readsShown, setReadsShown] = useState(0);
  const isLit = readsShown !== reads;
  useEffect(() => {
    if (!isLit) return undefined;
    const timer = setTimeout(() => setReadsShown(reads), motion.timing.SLOW);
    return () => clearTimeout(timer);
  }, [isLit, reads]);

  return (
    // Open, the keyboard covers the home indicator, so its inset drops.
    <KeyboardStickyView
      style={styles.host}
      offset={{ closed: 0, opened: bottom }}
    >
      <View
        style={[commonStyles.pageColumn, styles.tray(bottom)]}
        testID={barcodeTestIDs.scanTray}
      >
        {last ? (
          <ScannedProductRow
            {...last}
            atCamera={{ isLit, isTold: reads > 0 }}
          />
        ) : null}
        <View style={styles.sum}>
          <Text role="label" tone="secondary" style={styles.totals}>
            {t('scanList.totals', {
              products: t('scanList.products', { count: totals.products }),
              packages: t('scanList.packages', { count: totals.packages }),
            })}
          </Text>
          <Button
            size="medium"
            onPress={onDone}
            testID={barcodeTestIDs.scanDone}
          >
            {t('labels.done')}
          </Button>
        </View>
      </View>
    </KeyboardStickyView>
  );
};

const styles = StyleSheet.create(theme => ({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: theme.zIndex.raised,
  },
  tray: (bottomInset: number) => ({
    paddingTop: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: bottomInset + theme.spacing.md,
    backgroundColor: theme.colors.background,
    borderTopLeftRadius: theme.radii.xl,
    borderTopRightRadius: theme.radii.xl,
    borderCurve: 'continuous',
  }),
  sum: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  totals: {
    flex: 1,
  },
}));
