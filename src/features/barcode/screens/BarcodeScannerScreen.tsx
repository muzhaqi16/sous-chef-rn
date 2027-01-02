import React, { useState, useRef, useEffect, useEffectEvent } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import {
  Camera,
  useCameraDevices,
  type InterruptionReason,
  type TorchMode,
} from 'react-native-vision-camera';
import { useFocusEffect } from '@react-navigation/native';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import type { StaticScreenProps } from '@react-navigation/native';

import { useScanningState } from '#features/barcode/store/barcodeScannerStore';
import type { ScannedBarcode } from '#features/barcode/domain/scannedBarcode';
import { NEW_PASS, readInPass } from '#features/barcode/domain/scanPass';
import { useScanLookups } from '#features/barcode/hooks/useScanLookups';
import { needsName, rowOfBarcode } from '#features/pantry/domain/scanList';
import { useScanList } from '#features/pantry/hooks/useScanList';
import { useBarcodeOutput } from './useBarcodeOutput';
import { usePermission } from '#features/barcode/screens/usePermission';
import { ScanTray } from '../components/ScanTray';
import { ThemedBarcodeMask } from '../components/ThemedBarcodeMask';
import { useScannedRows } from '../components/useScannedRows';
import { Button } from '#components/molecules/Button';
import { IconButton } from '#components/atoms/IconButton';
import { HapticService } from '#services/haptic/HapticService';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useSelectedPantryId } from '#store/useAppStore';

import type { BarcodeSource } from '#features/barcode/types';
import { Text } from '#components/atoms/Text';
import { logger } from '#utils/environment';
import { commonStyles } from '#styles/commonStyles';
import { motion } from '#theme/motion';

export const BarcodeScannerScreen: React.FC<
  StaticScreenProps<
    | {
        source?: BarcodeSource;
        pantryId?: string;
        shoppingListId?: string;
      }
    | undefined
  >
> = ({ route }) => {
  const { t } = useTranslation('barcode');
  const { toSearchResults, toScanReview, goBack, navigation } =
    useAppNavigation();
  const { source, pantryId, shoppingListId } = route.params ?? {};
  const countOpened = useEffectEvent(() => {
    Telemetry.trackEvent('barcode_scan_opened', { source });
  });
  useEffect(() => countOpened(), []);
  const devices = useCameraDevices();
  const device = devices.find(d => d.position === 'back');

  const {
    isChecking: isCheckingPermission,
    isGranted: hasPermission,
    isBlocked,
    request: requestPermission,
    openSettings,
  } = usePermission('camera');

  // barcode state/hooks
  const hasNavigatedRef = useRef(false);

  const { setScanning, isScanning } = useScanningState();

  // local UI state
  const [isActive, setIsActive] = useState(false);
  // `undefined` means we have not commanded the torch during this camera
  // session. VisionCamera's torch updater skips a nullish `torchMode`, so
  // leaving it undefined is what keeps it from firing `setTorchMode('off')`
  // the moment the controller exists — before the session has opened, which
  // CameraX rejects with "Camera is not active.".
  const [torch, setTorch] = useState<TorchMode | undefined>(undefined);
  const flashEnabled = torch === 'on';
  // The camera only accepts torch commands while its session is running, and
  // start/stop are both asynchronous. Track the session's own started/stopped
  // events so a command issued mid-transition is deferred rather than rejected.
  const [isSessionRunning, setIsSessionRunning] = useState(false);
  // iPadOS turns the camera off for an app that doesn't fill the screen.
  const [needsFullScreen, setNeedsFullScreen] = useState(false);

  // For a pantry each package joins its list and the camera reads on; for a
  // shopping list or store mode the first one read opens its card.
  const selectedPantryId = useSelectedPantryId();
  const listPantryId =
    source === 'pantry' ? pantryId ?? selectedPantryId ?? undefined : undefined;
  const list = useScanList(listPantryId);
  const lookups = useScanLookups(
    // What is on top of the camera looks up for itself.
    isActive ? listPantryId : undefined,
    () => HapticService.warning(),
  );
  const { rowProps, isEditing, sheet } = useScannedRows(
    listPantryId,
    list,
    lookups,
  );
  const last = rowOfBarcode(list, list.lastRead);
  const pass = useRef(NEW_PASS);
  const [reads, setReads] = useState(0);

  const countPackages = (barcodes: readonly ScannedBarcode[]) => {
    const next = readInPass(pass.current, barcodes);
    pass.current = next.pass;
    if (next.counts.length === 0) return;
    next.counts.forEach(list.add);
    setReads(count => count + next.counts.length);
    const isKnownUnnamed = next.counts.some(({ value }) => {
      const row = rowOfBarcode(list, value);
      return !!row && needsName(row);
    });
    if (isKnownUnnamed) HapticService.warning();
    else HapticService.success();
  };

  const tellKept = useEffectEvent(() => {
    const { packages } = list.totals;
    // Not when the confirmation closes the camera beneath it.
    if (!listPantryId || packages === 0 || !navigation.isFocused()) return;
    toastService.info(t('scanList.kept', { count: packages }), {
      action: {
        label: t('scanList.review'),
        onPress: () => toScanReview({ pantryId: listPantryId }),
      },
    });
  });
  useEffect(
    () => navigation.addListener('beforeRemove', () => tellKept()),
    [navigation],
  );

  // 1) Ask for permission only after the screen SETTLES — on mount the OS
  //    dialog lands over the running stack push and the Add-to-Pantry sheet's
  //    blur-dismiss. A timer, not `transitionEnd` (unreachable through the root
  //    navigation's `EventMapCore`), covering both via their own constants.
  //    Armed on FOCUS: this screen is `React.lazy`, so its chunk can resolve at
  //    any point relative to the transition.
  const [screenSettled, setScreenSettled] = useState(false);
  const [onScannerFocus] = useState(() => () => {
    const handle = setTimeout(
      () => setScreenSettled(true),
      motion.timing.SLOW + motion.timing.STANDARD,
    );
    return () => clearTimeout(handle);
  });
  useFocusEffect(onScannerFocus);

  // Whether the request has been ISSUED AND RESOLVED. Until then nothing is
  // known about the user's intent, so the render below must not claim they
  // refused. `status` cannot answer this on Android: react-native-permissions
  // reports a never-requested permission as `RESULTS.DENIED` — that result
  // means "requestable", not "refused" — which `PermissionService` normalizes
  // to `'denied'`, indistinguishable from a real refusal. So track the ask.
  const [hasAskedPermission, setHasAskedPermission] = useState(false);

  useEffect(() => {
    if (!screenSettled) return;
    if (isCheckingPermission || hasPermission || isBlocked) return;
    let active = true;
    const ask = async () => {
      // Set on the throw path too: this flag is the only thing that lifts the
      // neutral screen, so swallowing a native rejection here would strand the
      // user on a blank screen with no way back.
      try {
        await requestPermission();
      } catch (e) {
        logger.warn('[BarcodeScanner] camera permission request failed', e);
      }
      if (active) setHasAskedPermission(true);
    };
    void ask();
    return () => {
      active = false;
    };
  }, [
    screenSettled,
    isCheckingPermission,
    hasPermission,
    isBlocked,
    requestPermission,
  ]);

  // 2) When screen focuses *and* permission granted, turn scanner on;
  //    when unfocused, turn it off.
  useFocusEffect(() => {
    if (!hasPermission) {
      // we'll show the "grant permission" UI instead
      return () => {};
    }
    hasNavigatedRef.current = false;
    setIsActive(true);
    setScanning(true);
    // Covers a focus where the session never started, so onStopped never ran.
    // Writing undefined can't emit a native command, so this is safe at any
    // point in the session's lifecycle.
    setTorch(undefined);

    return () => {
      setIsActive(false);
      setScanning(false);
      // The app may fill the screen by the time the scanner is back.
      setNeedsFullScreen(false);
    };
  });

  // 3) `useBarcodeOutput` normalizes VisionCamera's native output (iOS) and
  //    MLKit (Android) to `{ value, format }`. Formats are limited to the ones
  //    grocery items actually carry, for scan throughput. No QR: a pack's QR is
  //    a website or coupon, and the camera reads it before the bars beside it.
  const barcodeOutput = useBarcodeOutput({
    formats: [
      'ean-13', // most common grocery barcode
      'ean-8', // small packs and store brands, all of Trader Joe's own
      'upc-a', // US standard
      'upc-e', // UPC compressed
    ],
    onNothingRead: () => {
      pass.current = NEW_PASS;
    },
    onBarcodesRead: barcodes => {
      if (!isActive || hasNavigatedRef.current) return;
      if (listPantryId) {
        // What passes behind an open sheet is not being scanned.
        if (!isEditing) countPackages(barcodes);
        return;
      }
      const [first] = barcodes;
      if (!first) return;
      const { value, format } = first;
      hasNavigatedRef.current = true;
      setScanning(false);

      // Haptic feedback on successful barcode scan
      HapticService.success();

      toSearchResults({
        barcode: value,
        format,
        source,
        pantryId,
        shoppingListId,
      });
    },
    onError: error => {
      logger.warn('[BarcodeScanner] Scanner error:', error);
    },
  });

  const toggleFlash = () => setTorch(mode => (mode === 'on' ? 'off' : 'on'));

  const handleSessionStarted = () => setIsSessionRunning(true);
  const handleSessionStopped = () => {
    setIsSessionRunning(false);
    // Leave the next session dark rather than resuming with the torch lit.
    setTorch(undefined);
  };
  const handleInterruptionStarted = (reason: InterruptionReason) => {
    if (reason === 'video-device-not-available-with-multiple-foreground-apps') {
      setNeedsFullScreen(true);
    }
  };
  const handleCameraError = (error: Error) => {
    logger.error('[BarcodeScanner] Camera error:', error);
  };

  const handleGoBack = () => {
    // Dismiss the Barcode modal stack to reveal Home
    const rootNavigator = navigation.getParent();
    if (rootNavigator?.canGoBack()) {
      rootNavigator.goBack();
    } else {
      goBack();
    }
  };

  // A) Nothing truthful to show yet — a neutral screen, never the refusal UI:
  //    the request waits for `screenSettled`, so branch B would otherwise tell
  //    the user they refused something they were never asked. `isBlocked` is
  //    excluded because that IS a settled refusal.
  if (
    isCheckingPermission ||
    (!hasPermission && !isBlocked && !hasAskedPermission)
  ) {
    return <View style={styles.centeredContainer} />;
  }

  // B) No permission (denied/blocked) → ask the user
  if (!hasPermission) {
    return (
      <View style={styles.centeredContainer}>
        <Text role="heading" align="center" style={styles.messageText}>
          {t('errors.cameraPermission')}
        </Text>
        {isBlocked ? (
          <Button onPress={openSettings} variant="primary" size="medium">
            {t('labels.openSettings')}
          </Button>
        ) : (
          <Button onPress={requestPermission} variant="primary" size="medium">
            {t('labels.grantPermission')}
          </Button>
        )}
        <Button onPress={handleGoBack} variant="ghost" size="medium">
          {t('labels.cancel')}
        </Button>
      </View>
    );
  }

  // C) No camera hardware
  if (!device) {
    return (
      <View style={styles.centeredContainer}>
        <Text role="heading" align="center" style={styles.messageText}>
          {t('errors.noCameraDevice')}
        </Text>
        <Button onPress={handleGoBack} variant="primary" size="medium">
          {t('labels.goBack')}
        </Button>
      </View>
    );
  }

  // D) Permission granted & device ready → show scanner
  return (
    <View style={styles.container}>
      <Camera
        style={styles.camera}
        device={device}
        isActive={isActive}
        outputs={[barcodeOutput]}
        torchMode={isSessionRunning ? torch : undefined}
        onStarted={handleSessionStarted}
        onStopped={handleSessionStopped}
        onInterruptionStarted={handleInterruptionStarted}
        onInterruptionEnded={() => setNeedsFullScreen(false)}
        onError={handleCameraError}
        enableNativeZoomGesture
      />

      {needsFullScreen ? (
        <NeedsFullScreen />
      ) : (
        <ThemedBarcodeMask
          width={280}
          height={200}
          showAnimatedLine={isScanning}
          lineAnimationDuration={2000}
        />
      )}

      <View style={styles.header}>
        <IconButton
          name="close"
          onPress={handleGoBack}
          size="md"
          filled={{ size: 'xl', tone: 'scrim' }}
          accessibilityLabel={t('barcodeScanner.closeScanner')}
        />
        <Text
          role="heading"
          accessibilityRole="header"
          style={styles.headerTitle}
        >
          {t('labels.scanBarcode')}
        </Text>
        <IconButton
          name={flashEnabled ? 'flash' : 'flash-off'}
          onPress={toggleFlash}
          size="md"
          filled={{ size: 'xl', tone: 'scrim' }}
          accessibilityLabel={
            flashEnabled
              ? t('barcodeScanner.flashOff')
              : t('barcodeScanner.flashOn')
          }
          disabledReason={
            device.hasTorch ? undefined : t('barcodeScanner.noFlash')
          }
        />
      </View>

      {list.rows.length > 0 && listPantryId ? (
        <ScanTray
          last={last ? rowProps(last) : null}
          totals={list.totals}
          reads={reads}
          onDone={() => toScanReview({ pantryId: listPantryId })}
        />
      ) : (
        !needsFullScreen && <ScanInstructions isScanning={isScanning} />
      )}
      {sheet}
    </View>
  );
};

/** In place of the picture, while the system withholds the camera. */
const NeedsFullScreen: React.FC = () => {
  const { t } = useTranslation('barcode');
  return (
    <View style={styles.needsFullScreen}>
      <Text role="heading" align="center" style={styles.messageText}>
        {t('barcodeScanner.needsFullScreen.title')}
      </Text>
      <Text role="body" align="center" style={styles.messageText}>
        {t('barcodeScanner.needsFullScreen.body')}
      </Text>
    </View>
  );
};

/** What to do with the camera, until something has been scanned. */
const ScanInstructions: React.FC<{ isScanning: boolean }> = ({
  isScanning,
}) => {
  const { t } = useTranslation('barcode');
  return (
    <>
      <View style={styles.instructionsContainer}>
        <View style={[commonStyles.pageColumn, styles.instructionsCard]}>
          <Text
            role="bodyStrong"
            align="center"
            style={styles.instructionsText}
          >
            {t('instructions.pointCamera')}
          </Text>
          {!!isScanning && (
            <Text
              role="caption"
              align="center"
              style={styles.subInstructionsText}
            >
              {t('instructions.barcodeVisible')}
            </Text>
          )}
        </View>
      </View>

      <View style={styles.bottomControls}>
        <View style={styles.scanIndicator}>
          <View style={[styles.scanDot, isScanning && styles.scanDotActive]} />
          <Text role="label" style={styles.scanStatusText}>
            {isScanning ? t('status.scanning') : t('status.readyToScan')}
          </Text>
        </View>
      </View>
    </>
  );
};

const styles = StyleSheet.create((theme, rt) => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.black,
  },
  camera: { flex: 1 },
  centeredContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.black,
    paddingHorizontal: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  needsFullScreen: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    backgroundColor: theme.colors.black,
    paddingHorizontal: theme.spacing.lg,
    gap: theme.spacing.sm,
  },
  messageText: {
    color: theme.colors.onScrim,
  },
  header: {
    position: 'absolute',
    top: theme.spacing.md,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    zIndex: theme.zIndex.raised,
  },
  headerTitle: {
    color: theme.colors.onScrim,
  },
  instructionsContainer: {
    position: 'absolute',
    top: '25%',
    left: theme.spacing.lg,
    right: theme.spacing.lg,
    zIndex: theme.zIndex.raised,
  },
  instructionsCard: {
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.overlays.dark,
    alignItems: 'center',
    ...theme.shadows.lg,
  },
  instructionsText: {
    color: theme.colors.onScrim,
    marginBottom: theme.spacing.xs,
  },
  subInstructionsText: {
    color: theme.colors.onScrim,
    opacity: 0.85,
  },
  bottomControls: {
    position: 'absolute',
    bottom: rt.insets.bottom + theme.spacing.md,
    left: theme.spacing.lg,
    right: theme.spacing.lg,
    alignItems: 'center',
    zIndex: theme.zIndex.raised,
  },
  scanIndicator: { alignItems: 'center' },
  scanDot: {
    width: 12,
    height: 12,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.overlays.medium,
    marginBottom: theme.spacing.sm,
  },
  scanDotActive: { backgroundColor: theme.colors.primary },
  scanStatusText: {
    color: theme.colors.onScrim,
  },
}));
