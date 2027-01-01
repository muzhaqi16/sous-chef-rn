import type { ComponentProps, ReactNode } from 'react';
import { useRef, useEffect, useContext, useState } from 'react';
import { Keyboard, useWindowDimensions, View } from 'react-native';
import {
  BottomSheetModal as GorhomBottomSheetModal,
  type BottomSheetBackgroundProps,
  type BottomSheetModalProps,
} from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet, withUnistyles } from 'react-native-unistyles';
import { NavigationContext } from '@react-navigation/native';
import { useSharedBottomSheetConfigs } from '#hooks/ui/useSharedBottomSheetConfigs';
import { useBottomSheetBackHandler } from '#hooks/ui/useBottomSheetBackHandler';
import { useBottomSheetBackdropClaim } from '#hooks/ui/useBottomSheetBackdropClaim';
import { usePageColumn } from '#hooks/ui/usePageColumn';
import { spacing } from '#theme/foundations/spacing';

// gorhom's default background is an "adjustable" TalkBack stop ("Bottom
// Sheet") ahead of the content; this paints the same and takes no stop. A
// sheet closes by its own controls or Back.
const SheetBackground = ({
  pointerEvents,
  style,
}: BottomSheetBackgroundProps) => (
  <View pointerEvents={pointerEvents} style={[styles.background, style]} />
);

const styles = StyleSheet.create(theme => ({
  background: { borderRadius: theme.radii.xl },
}));

const ThemedModalShell = withUnistyles(GorhomBottomSheetModal, theme => ({
  backgroundStyle: { backgroundColor: theme.colors.surface },
  handleIndicatorStyle: { backgroundColor: theme.colors.textSecondary },
}));

/**
 * What a sheet as tall as the window leaves free above it. Never none: when the
 * window changes its size gorhom skips a move to the very top, and a sheet open
 * as a phone turns sideways stays half off the screen. (@gorhom/bottom-sheet
 * 5.2.14; seen on a simulator)
 */
const TOP_GAP = spacing.sm;

type ThemedBottomSheetModalProps = Omit<
  ComponentProps<typeof ThemedModalShell>,
  'children'
> & { children: ReactNode };

/**
 * Theme-reactive `BottomSheetModal`, re-exported under the gorhom name so only
 * the import source changes at a call site. It lies over the page's column, as
 * wide as it.
 */
const ThemedBottomSheetModal = ({
  children,
  onAnimate,
  style,
  ...props
}: ThemedBottomSheetModalProps) => {
  const { left, right } = usePageColumn();
  const { height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  return (
    <ThemedModalShell
      maxDynamicContentSize={height - top - TOP_GAP}
      // gorhom makes the content one accessible element by default, which hides
      // every row and button inside it from VoiceOver.
      accessible={false}
      accessibilityRole={null}
      accessibilityLabel={null}
      backgroundComponent={SheetBackground}
      {...props}
      // gorhom pins a sheet to both sides, so its margins set its width.
      style={[style, { marginLeft: left, marginRight: right }]}
      // Android hands the focus of an input unmounted with the sheet to the
      // first field on the screen beneath, keyboard and all; blurred as the
      // close starts, it goes nowhere.
      onAnimate={(fromIndex, toIndex, fromPosition, toPosition) => {
        if (toIndex === -1) Keyboard.dismiss();
        onAnimate?.(fromIndex, toIndex, fromPosition, toPosition);
      }}
    >
      {children}
    </ThemedModalShell>
  );
};

export { ThemedBottomSheetModal as BottomSheetModal };

/**
 * Ref type for callsites — the gorhom class, since the wrapped component's value
 * type is not a usable type position. `unknown` because gorhom 5.2.14 defaults
 * the `present(data)` payload generic to `never`.
 */
export type BottomSheetModalRef = GorhomBottomSheetModal<unknown>;

/** Input the sheet's content holds, which a close would drop. */
export interface SheetDiscardGuard {
  holds: () => boolean;
  /** Runs `close` at once, or once the person agrees to discard the input. */
  requestClose: (close: () => void) => void;
}

export interface UseStandardBottomSheetOptions {
  /** When provided, auto-manages present/dismiss. Omit to manage presentation manually via ref. */
  visible?: boolean;
  onDismiss: () => void;
  snapPoints: (string | number)[];
  keyboardBehavior?: 'extend' | 'fillParent' | 'interactive';
  enableDynamicSizing?: boolean;
  /** Wrapped, so the hook drives the backdrop slot off gorhom's index. */
  onChange?: (index: number, position: number, type: number) => void;
  /** Wrapped, so the hook claims the backdrop at the open-animation start. */
  onAnimate?: (
    fromIndex: number,
    toIndex: number,
    fromPosition: number,
    toPosition: number,
  ) => void;
  /** Asked before a close the owner did not make: a drag, the backdrop, Back. */
  discardGuard?: SheetDiscardGuard;
  /** `push` keeps a host sheet open beneath this one, and dims it. */
  stackBehavior?: BottomSheetModalProps['stackBehavior'];
}

// Gorhom expects the snap-point type literal even though we don't branch on it.
type SnapPointType = Parameters<
  NonNullable<BottomSheetModalProps['onChange']>
>[2];

/**
 * A sheet's drag is up or down. Without it gorhom's starts on a move in any
 * direction, and on Android takes a sideways one from the slider beneath the
 * finger before the slider can claim it (@gorhom/bottom-sheet 5.2.14). The
 * wider offset sideways lets a slanted swipe still move the sheet.
 */
const SHEET_DRAG = {
  activeOffsetY: [-10, 10],
  failOffsetX: [-20, 20],
} satisfies Partial<BottomSheetModalProps>;

/**
 * BottomSheetModal boilerplate: ref, insets, configs, back handler,
 * present/dismiss reconciliation, common props. The dim is the app-level
 * `GlobalBackdrop`, claimed and released here, decoupling the slot from the
 * portal's mount; a `push` sheet's `backdropComponent` only dims its host.
 */
export function useStandardBottomSheet({
  visible,
  onDismiss,
  snapPoints,
  keyboardBehavior,
  enableDynamicSizing = false,
  onChange: userOnChange,
  onAnimate: userOnAnimate,
  discardGuard,
  stackBehavior,
}: UseStandardBottomSheetOptions) {
  const insets = useSafeAreaInsets();
  const ref = useRef<GorhomBottomSheetModal<unknown>>(null);
  const animationConfigs = useSharedBottomSheetConfigs();
  // A close this sheet's owner made, or one the person agreed to: never asked.
  const closingRef = useRef(false);
  // An owner that unmounts the sheet closes it: gorhom then animates the close
  // with the content still mounted, which would read as a drag.
  useEffect(
    () => () => {
      closingRef.current = true;
    },
    [],
  );
  const discardGuardRef = useRef(discardGuard);
  useEffect(() => {
    discardGuardRef.current = discardGuard;
  });
  const dismissNow = () => {
    closingRef.current = true;
    ref.current?.dismiss();
  };
  // What the backdrop and Back dismiss: through the guard, unlike the owner.
  // Built once, as it reads only refs.
  const [guardedRef] = useState(() => ({
    current: {
      dismiss: () => {
        const guard = discardGuardRef.current;
        if (guard) guard.requestClose(dismissNow);
        else dismissNow();
      },
    },
  }));

  const {
    animatedIndex,
    onChange: handleBackdrop,
    onAnimate: handleBackdropAnimate,
    release: releaseBackdrop,
    hostScrim,
  } = useBottomSheetBackdropClaim(guardedRef);

  // 'interactive' lifts the sheet by the keyboard height measured from its
  // TALLEST snap point (`max(0, highestDetentPosition - keyboardHeight)`), so a
  // tall extra snap point drives that to 0 and the sheet goes full screen the
  // instant a field is focused. Declare only the snap points the sheet wants.
  const resolvedKeyboardBehavior = keyboardBehavior ?? 'interactive';

  // ONE effect reconciles `active = visible && isFocused` against
  // `isPresentedRef`. The blur-dismiss is REQUIRED: the modal portals ABOVE the
  // navigation container, so an open sheet obscures a newly-pushed screen.
  // `isPresentedRef` is the CURRENT state, not "ever presented", which dodges
  // gorhom 5.2.14's wedge: `dismiss()` on a never-presented modal flips it to
  // DISMISSING and every later `present()` is skipped.
  const navigation = useContext(NavigationContext);
  const [isFocused, setIsFocused] = useState(
    () => navigation?.isFocused() ?? true,
  );

  useEffect(() => {
    if (!navigation) return;
    const unsubFocus = navigation.addListener('focus', () =>
      setIsFocused(true),
    );
    const unsubBlur = navigation.addListener('blur', () => setIsFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [navigation]);

  // Only while actually on screen: `visible` stays true across a navigation
  // away, so a handler gated on it alone stays subscribed on the pushed screen
  // and swallows back there.
  useBottomSheetBackHandler(guardedRef, (visible ?? false) && isFocused);

  const isPresentedRef = useRef(false);
  // Marks a dismiss caused purely by blur, so `safeOnDismiss` does not notify
  // the consumer — clearing `visible` would stop the sheet re-presenting.
  const blurDismissRef = useRef(false);
  useEffect(() => {
    if (visible === undefined) return;
    const active = visible && isFocused;
    if (active && !isPresentedRef.current) {
      isPresentedRef.current = true;
      closingRef.current = false;
      // A rapid blur → refocus interrupts the close, so gorhom never fires
      // onDismiss and a stale flag would swallow the next genuine one.
      blurDismissRef.current = false;
      // A field focused beneath would keep the keyboard over the sheet and take
      // what is typed.
      Keyboard.dismiss();
      ref.current?.present();
    } else if (!active && isPresentedRef.current) {
      isPresentedRef.current = false;
      closingRef.current = true;
      // `!active` with `visible` still true means the screen blurred (not a
      // consumer close) — flag it so `safeOnDismiss` preserves `visible`.
      if (visible) {
        blurDismissRef.current = true;
      }
      ref.current?.dismiss();
      if (visible) {
        // Blur path only: a dismiss can unmount the portal before `onChange(-1)`
        // reaches JS, stranding the claim as an invisible tap blocker. The
        // incoming screen covers the dim, so an instant release is invisible.
        releaseBackdrop();
      }
    }
  }, [visible, isFocused, releaseBackdrop]);

  // The caller's onChange lives in a ref, so a changing identity does not churn
  // `handleChange` and force gorhom to rewire.
  const userOnChangeRef = useRef(userOnChange);
  useEffect(() => {
    userOnChangeRef.current = userOnChange;
  });

  /** The stop gorhom last settled on; a lift above it is temporary. */
  const stopRef = useRef(-1);
  const handleChange = (
    index: number,
    position: number,
    type: SnapPointType,
  ): void => {
    stopRef.current = index;
    handleBackdrop(index);
    userOnChangeRef.current?.(index, position, type);
  };

  // A touch as the keyboard leaves makes gorhom skip its `restore` and keep the
  // lifted position, its content clipped above an empty band. Back to the stop
  // the sheet is on.
  useEffect(() => {
    if (!visible) return;
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      if (stopRef.current >= 0) ref.current?.snapToIndex(stopRef.current);
    });
    return () => hidden.remove();
  }, [visible]);

  // Same for onAnimate, which is what fires the backdrop claim at the
  // open-animation start.
  const userOnAnimateRef = useRef(userOnAnimate);
  useEffect(() => {
    userOnAnimateRef.current = userOnAnimate;
  });

  const handleAnimate = (
    fromIndex: number,
    toIndex: number,
    fromPosition: number,
    toPosition: number,
  ): void => {
    // A drag closing a sheet that holds input: back up, then ask. gorhom sends
    // this as the close starts, and a gesture's close is not a forced one, so
    // the snap replaces it.
    const guard = discardGuardRef.current;
    if (
      toIndex === -1 &&
      fromIndex >= 0 &&
      !closingRef.current &&
      guard?.holds()
    ) {
      ref.current?.snapToIndex(fromIndex);
      guard.requestClose(dismissNow);
      return;
    }
    // gorhom refuses a snap only during a forced close, so a keyboard leaving
    // mid-drag-close would snap the sheet back open.
    if (toIndex === -1) stopRef.current = -1;
    handleBackdropAnimate(fromIndex, toIndex);
    userOnAnimateRef.current?.(fromIndex, toIndex, fromPosition, toPosition);
  };

  // gorhom renders the sheet through a portal a render behind, and a close
  // binds its callback as it starts: a handler changed in the render that
  // closes the sheet would run as the one before it.
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  });

  // Gorhom fires `onClose` and `onChange(-1)` from separate animated reactions;
  // if `onClose` wins it unmounts the portal first and the claim leaks, so the
  // release is repeated here (idempotent).
  const safeOnDismiss = () => {
    // BEFORE `onDismiss` runs and clears the parent's `visible`, so the effect
    // skips a redundant `dismiss()` that would wedge the next `present()`.
    isPresentedRef.current = false;
    handleBackdrop(-1);
    // A blur dismiss must NOT notify the consumer: `visible` staying true is
    // what lets the focus effect re-present the sheet. gorhom unmounts its
    // content meanwhile, so what must outlive a blur lives in the parent.
    if (blurDismissRef.current) {
      blurDismissRef.current = false;
      return;
    }
    onDismissRef.current();
  };

  // Theme-derived `backgroundStyle` / `handleIndicatorStyle` come from the
  // wrapped `BottomSheetModal` above — no theme reads here.
  const modalProps: Partial<BottomSheetModalProps> = {
    ...SHEET_DRAG,
    snapPoints,
    enablePanDownToClose: true,
    enableDynamicSizing,
    topInset: insets.top,
    onDismiss: safeOnDismiss,
    onChange: handleChange,
    onAnimate: handleAnimate,
    animatedIndex,
    animationConfigs,
    keyboardBehavior: resolvedKeyboardBehavior,
    keyboardBlurBehavior: 'restore',
    android_keyboardInputMode: 'adjustPan',
    stackBehavior,
    backdropComponent: stackBehavior === 'push' ? hostScrim : undefined,
  };

  const contentContainerStyle = { paddingBottom: insets.bottom + 16 };

  return {
    ref,
    modalProps,
    contentContainerStyle,
  };
}
