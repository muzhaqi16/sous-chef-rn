'use no memo';
import React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { CommonActions } from '@react-navigation/native';
import { Text } from '#components/atoms/Text';
import { t } from '#i18n';
import { lightTheme } from '#theme/themes';
import {
  GlobalBackdrop,
  OverlayBackdropProvider,
} from '#components/providers/OverlayBackdropProvider';
import { kitTestIDs } from '#components/testIDs';
import { navigationRef } from '#services/NavigationService';
import {
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { hardwareBack } from '#/test-utils/hardwareBack';
import { modalsPresented } from '#/test-utils/gorhomEdge';
import { ActionTray } from '../ActionTray';
import type { ActionTrayProps } from '../types';

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

describe('ActionTray', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.mocked(useSafeAreaInsets).mockReturnValue(NO_INSETS);
  });

  const tray = (
    visible: boolean,
    props: Partial<Omit<ActionTrayProps, 'visible'>> = {},
  ) => (
    <ActionTray visible={visible} onDismiss={jest.fn()} {...props}>
      <Text>Content</Text>
    </ActionTray>
  );
  const shown = () => screen.queryByText('Content') !== null;
  const closeButton = () =>
    screen.getByRole('button', { name: t('labels.close') });
  // The app-wide backdrop an open tray claims, as the app root mounts it.
  const withBackdrop = (ui: React.ReactElement) => (
    <OverlayBackdropProvider>
      {ui}
      <GlobalBackdrop />
    </OverlayBackdropProvider>
  );
  const dimmed = () =>
    screen.queryByTestId(kitTestIDs.overlayBackdrop) !== null;

  /** Renders the tray closed, then opens it over the app's backdrop. */
  const openTray = (onDismiss: () => void = jest.fn()) => {
    const view = render(withBackdrop(tray(false, { onDismiss })));
    view.rerender(withBackdrop(tray(true, { onDismiss })));
    return view;
  };

  it('renders nothing when not opened', () => {
    const { toJSON } = render(tray(false));
    expect(toJSON()).toBeNull();
  });

  it('renders its content and title once visible', () => {
    const view = render(tray(false, { title: 'Actions' }));
    view.rerender(tray(true, { title: 'Actions' }));
    expect(screen.getByText('Content')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Actions' })).toBeOnTheScreen();
  });

  // A touch never reaches past the parent's bounds on Android, so the target
  // is laid out at the floor rather than extended by a slop.
  it('takes a close at the platform floor around its 32 dp chip', () => {
    openTray();

    expect(closeButton()).toHaveStyle({
      minWidth: lightTheme.sizes.touchTarget.min,
      minHeight: lightTheme.sizes.touchTarget.min,
    });
  });

  // The keyboard lifts it to the top of the room it is given, and it would stay.
  it('rises with the keyboard no higher than the status bar, and comes back down', () => {
    jest.mocked(useSafeAreaInsets).mockReturnValue({ ...NO_INSETS, top: 47 });
    openTray();

    const [presented] = modalsPresented();
    expect(presented?.topInset).toBe(47);
    expect(presented?.keyboardBlurBehavior).toBe('restore');
  });

  it('takes the Android back press only while the tray is open', () => {
    const back = hardwareBack();
    const view = render(tray(false));
    // Closed: the press goes on to navigation.
    expect(back.press()).toBe(false);

    view.rerender(tray(true));
    // Open: the press closes the tray.
    expect(back.press()).toBe(true);
    expect(shown()).toBe(false);
  });

  it('tears down when its screen loses focus while open', () => {
    const onDismiss = jest.fn();
    renderOnDevice(tray(true, { onDismiss }), {
      screens: { Barcode: standIn },
    });
    expect(shown()).toBe(true);

    act(() => {
      navigationRef.dispatch(CommonActions.navigate('Barcode'));
    });

    expect(screen.getByText(standInText('Barcode'))).toBeVisible();
    expect(
      screen.queryByText('Content', { includeHiddenElements: true }),
    ).toBeNull();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  // Gorhom skips onChange(-1) entirely when a close interrupts an open
  // animation that never settled (its internal animatedCurrentIndex is still
  // -1, so the settled-closed index "didn't change"); in that path only
  // onDismiss fires, from the modal's unmount(). Keying cleanup off
  // onChange(-1) alone leaked the backdrop claim — `mounted` stayed true and
  // the global dim stuck at full opacity.
  describe('dismissal cleanup', () => {
    it('releases the backdrop claim and tells its owner when gorhom fires only onDismiss (skipped onChange)', async () => {
      const owner = jest.fn();
      openTray(owner);
      expect(dimmed()).toBe(true);

      // gorhom's mock reports a dismissal with onDismiss alone.
      await userEvent.setup().press(closeButton());

      expect(shown()).toBe(false);
      expect(owner).toHaveBeenCalledTimes(1);
      // Released with React state, not gorhom's events.
      expect(dimmed()).toBe(false);
    });

    it("tells its owner exactly once when a blur and gorhom's dismissal both close it", async () => {
      const owner = jest.fn();
      const view = renderOnDevice(
        withBackdrop(tray(true, { onDismiss: owner })),
        {
          screens: { Barcode: standIn },
        },
      );

      // Hidden by its owner, it closes, and gorhom reports the dismissal once
      // the close has run; navigating away first closes it on the blur.
      view.rerender(withBackdrop(tray(false, { onDismiss: owner })));
      act(() => {
        navigationRef.dispatch(CommonActions.navigate('Barcode'));
      });
      await act(() => Promise.resolve());

      expect(owner).toHaveBeenCalledTimes(1);
      expect(dimmed()).toBe(false);
    });

    it('re-arms the dedupe on reopen so the next close tells its owner again', async () => {
      const owner = jest.fn();
      const view = openTray(owner);

      await userEvent.setup().press(closeButton());
      expect(owner).toHaveBeenCalledTimes(1);

      view.rerender(withBackdrop(tray(false, { onDismiss: owner })));
      view.rerender(withBackdrop(tray(true, { onDismiss: owner })));
      expect(shown()).toBe(true);

      fireEvent(screen.getByText('Content'), 'change', -1);

      expect(owner).toHaveBeenCalledTimes(2);
      expect(shown()).toBe(false);
    });
  });
});
