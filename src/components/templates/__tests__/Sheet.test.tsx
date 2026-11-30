import React, { useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import { Pressable } from '#components/atoms/themedComponents';
import { Text } from '#components/atoms/Text';
import { alertService } from '#services/alertService';
import { t } from '#i18n';
import { lightTheme } from '#theme/themes';
import { Sheet, type SheetMode } from '../Sheet';
import { SheetHeader } from '../SheetHeader';
import { SheetHeaderSlot } from '../SheetHeaderSlot';
import { useSheetUnsavedInput } from '../SheetCloseGuard';

/** A draft held inside the sheet's content, as a sheet's form holds its fields. */
const Draft = () => {
  const [taps, setTaps] = useState(0);
  return (
    <Pressable accessibilityLabel="add one" onPress={() => setTaps(taps + 1)}>
      <Text>{`taps ${taps}`}</Text>
    </Pressable>
  );
};

/** What the sheet's parent holds lives on through a closing. */
const Parent = ({ visible }: { visible: boolean }) => {
  const [kept, setKept] = useState(0);
  return (
    <Sheet visible={visible} onDismiss={() => undefined} snapPoints={['50%']}>
      <Pressable
        accessibilityLabel="keep one"
        onPress={() => setKept(kept + 1)}
      >
        <Text>{`kept ${kept}`}</Text>
      </Pressable>
      <Draft />
    </Sheet>
  );
};

describe('Sheet', () => {
  // The modal unmounts its content once dismissed (gorhom 5.2.14), so a
  // sheet's own form state needs no reset of its own.
  it('opens fresh: what its content held goes with the closing', () => {
    const { rerender } = render(<Parent visible />);
    fireEvent.press(screen.getByLabelText('add one'));
    expect(screen.getByText('taps 1')).toBeTruthy();

    rerender(<Parent visible={false} />);
    rerender(<Parent visible />);

    expect(screen.getByText('taps 0')).toBeTruthy();
  });

  it('keeps what its parent holds, for a sheet that keeps unsent input', () => {
    const { rerender } = render(<Parent visible />);
    fireEvent.press(screen.getByLabelText('keep one'));

    rerender(<Parent visible={false} />);
    rerender(<Parent visible />);

    expect(screen.getByText('kept 1')).toBeTruthy();
  });

  // gorhom measures its handle slot into a content-sized sheet's height and
  // holds it above the scroll; a bar in the content is counted only by a view
  // that cannot scroll.
  const handleSlot = () => {
    const [modal] = screen.UNSAFE_root.findAll(
      node => typeof node.props.handleComponent === 'function',
    );
    return modal?.props.handleComponent as React.ComponentType;
  };

  it.each<SheetMode>(['view', 'form', 'list'])(
    "holds the bar in gorhom's handle slot, on the page gutter, in a %s sheet",
    mode => {
      render(
        <Sheet
          mode={mode}
          visible
          onDismiss={() => undefined}
          snapPoints={['50%']}
          title="Pick some"
        >
          <Draft />
        </Sheet>,
      );

      const bar = screen.UNSAFE_getByType(handleSlot());
      expect(within(bar).getByText('Pick some')).toBeTruthy();
      expect(within(bar).queryByLabelText('add one')).toBeNull();
      // The title's row: the nearest host view above it.
      let row = screen.getByText('Pick some').parent;
      while (row && typeof row.type !== 'string') row = row.parent;
      expect(row).toHaveStyle({
        paddingHorizontal: lightTheme.layout.pageGutter,
      });
    },
  );

  // gorhom renders the slot as a component: a new one would remount the bar.
  it('keeps one bar for its life, showing what its owner last rendered', () => {
    const Titled = ({ title }: { title: string }) => (
      <Sheet
        visible
        onDismiss={() => undefined}
        snapPoints={['50%']}
        title={title}
      >
        <Draft />
      </Sheet>
    );
    const { rerender } = render(<Titled title="First" />);
    const first = handleSlot();

    rerender(<Titled title="Second" />);

    expect(handleSlot()).toBe(first);
    expect(screen.getByText('Second')).toBeTruthy();
  });

  // Content past the window is reached only by scrolling it.
  it.each<SheetMode>(['view', 'form'])(
    'scrolls the content of a %s sheet, whatever its height',
    mode => {
      const { BottomSheetScrollView } = jest.requireMock<{
        BottomSheetScrollView: React.ComponentType;
      }>('@gorhom/bottom-sheet');
      render(
        <Sheet
          mode={mode}
          visible
          onDismiss={() => undefined}
          snapPoints={[]}
          enableDynamicSizing
        >
          <Draft />
        </Sheet>,
      );

      const scroll = screen.UNSAFE_getByType(BottomSheetScrollView);
      expect(within(scroll).getByLabelText('add one')).toBeTruthy();
    },
  );

  // gorhom lifts a short sheet whole above the keyboard; a keyboard-aware
  // scroll in it would make that room again and push the field out of view.
  it.each([
    ['30%', false],
    ['55%', false],
    ['85%', true],
  ])('scrolls a %s form keyboard-aware: %s', (snap, keyboardAware) => {
    render(
      <Sheet
        mode="form"
        visible
        onDismiss={() => undefined}
        snapPoints={[snap]}
      >
        <Text>a field</Text>
      </Sheet>,
    );

    // The keyboard-aware scroll is a ScrollView here; gorhom's is a View.
    let node = screen.getByText('a field').parent;
    let inKeyboardAware = false;
    while (node) {
      if (String(node.type) === 'RCTScrollView') inKeyboardAware = true;
      node = node.parent;
    }
    expect(inKeyboardAware).toBe(keyboardAware);
  });

  // A sheet stacked over its host pushes, where gorhom's `switch` minimizes it.
  it('lets a modal option replace the standard value', () => {
    render(
      <Sheet
        visible
        onDismiss={() => undefined}
        snapPoints={['50%']}
        modalOptions={{ stackBehavior: 'push' }}
      >
        <Draft />
      </Sheet>,
    );

    expect(screen.UNSAFE_getByProps({ stackBehavior: 'push' })).toBeTruthy();
  });

  describe('with input its content holds', () => {
    const HeldInput = ({ unsaved }: { unsaved: boolean }) => {
      useSheetUnsavedInput(unsaved);
      return <Text>form</Text>;
    };
    const FormSheet = ({
      visible = true,
      unsaved,
      onDismiss,
    }: {
      visible?: boolean;
      unsaved: boolean;
      onDismiss: () => void;
    }) => (
      <Sheet
        visible={visible}
        onDismiss={onDismiss}
        snapPoints={['50%']}
        header={<SheetHeader title="Edit" onClose={onDismiss} />}
      >
        <HeldInput unsaved={unsaved} />
      </Sheet>
    );
    // gorhom's own drag close, as it reports the close starting.
    const onAnimate = () =>
      screen.UNSAFE_root.findAll(
        node => typeof node.props.onAnimate === 'function',
      )[0]?.props.onAnimate as (from: number, to: number) => void;
    // Discard, then the dismissal gorhom finishes after its close animation.
    const discard = async (alert: jest.SpyInstance) => {
      const [, , buttons] = alert.mock.calls[0] ?? [];
      await act(async () => {
        buttons?.[1]?.onPress?.();
        await Promise.resolve();
      });
    };

    let alert: jest.SpyInstance;
    beforeEach(() => {
      alert = jest.spyOn(alertService, 'alert').mockImplementation(() => {});
      // A global mock already: the spy is that mock, its calls kept across tests.
      alert.mockClear();
    });
    afterEach(() => jest.restoreAllMocks());

    it('asks before its close drops it, and closes on Discard', async () => {
      const onDismiss = jest.fn();
      render(<FormSheet unsaved onDismiss={onDismiss} />);

      fireEvent.press(screen.getByTestId('header-close-button'));

      expect(alert).toHaveBeenCalledWith(
        t('confirmations.discardChangesTitle'),
        t('confirmations.discardChanges'),
        expect.any(Array),
      );
      expect(onDismiss).not.toHaveBeenCalled();
      await discard(alert);
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    // The bar its content renders lands in gorhom's handle, outside the content.
    it('asks before the close of a bar its content renders drops it', () => {
      const onDismiss = jest.fn();
      render(
        <Sheet
          visible
          onDismiss={onDismiss}
          snapPoints={['50%']}
          headerFromContent
        >
          <SheetHeaderSlot>
            <SheetHeader title="Edit" onClose={onDismiss} />
          </SheetHeaderSlot>
          <HeldInput unsaved />
        </Sheet>,
      );

      fireEvent.press(screen.getByTestId('header-close-button'));

      expect(alert).toHaveBeenCalledTimes(1);
      expect(onDismiss).not.toHaveBeenCalled();
    });

    it('closes at once when nothing is typed', () => {
      const onDismiss = jest.fn();
      render(<FormSheet unsaved={false} onDismiss={onDismiss} />);

      fireEvent.press(screen.getByTestId('header-close-button'));

      expect(alert).not.toHaveBeenCalled();
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('asks before a drag drops it, and closes on Discard', async () => {
      const onDismiss = jest.fn();
      render(<FormSheet unsaved onDismiss={onDismiss} />);

      act(() => onAnimate()(0, -1));

      expect(alert).toHaveBeenCalledTimes(1);
      expect(onDismiss).not.toHaveBeenCalled();
      await discard(alert);
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('still asks for a form once one stacked over it has gone', () => {
      const Stacked = ({ stacked }: { stacked: boolean }) => (
        <Sheet
          visible
          onDismiss={() => undefined}
          snapPoints={['50%']}
          header={<SheetHeader title="Edit" onClose={() => undefined} />}
        >
          <HeldInput unsaved />
          {stacked ? <HeldInput unsaved={false} /> : null}
        </Sheet>
      );
      const { rerender } = render(<Stacked stacked />);
      rerender(<Stacked stacked={false} />);

      fireEvent.press(screen.getByTestId('header-close-button'));

      expect(alert).toHaveBeenCalledTimes(1);
    });

    it('never asks for a close its owner makes, as after a save', () => {
      const onDismiss = jest.fn();
      const { rerender } = render(<FormSheet unsaved onDismiss={onDismiss} />);
      const closing = onAnimate();

      rerender(<FormSheet visible={false} unsaved onDismiss={onDismiss} />);
      act(() => closing(0, -1));

      expect(alert).not.toHaveBeenCalled();
    });
  });
});
