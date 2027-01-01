import React from 'react';
import {
  DeviceEventEmitter,
  Dimensions,
  Platform,
  type KeyboardEvent,
  type KeyboardMetrics,
} from 'react-native';
import {
  act,
  render,
  renderHook,
  screen,
  userEvent,
} from '@testing-library/react-native';
import {
  ANIMATION_STATUS,
  KEYBOARD_STATUS,
  useBottomSheetInternal,
} from '@gorhom/bottom-sheet';
import { useAnimatedReaction } from 'react-native-reanimated';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { Sheet, type SheetMode } from '#components/templates/Sheet';
import { ThemedTextInput, type ThemedTextInputRef } from '../themedComponents';

const fieldIn = (mode: SheetMode) =>
  function SheetHoldingField({ children }: { children: React.ReactNode }) {
    return (
      <Sheet mode={mode} visible onDismiss={() => undefined}>
        <ThemedTextInput testID="input" />
        {children}
      </Sheet>
    );
  };

const openKeyboard = (at: Pick<KeyboardMetrics, 'screenY' | 'height'>) => {
  const opening: KeyboardEvent = {
    duration: 0,
    easing: 'keyboard',
    endCoordinates: { screenX: 0, width: 400, ...at },
  };
  act(() => {
    DeviceEventEmitter.emit('keyboardWillShow', opening);
  });
};

describe('ThemedTextInput in a sheet', () => {
  const windowHeight = Dimensions.get('window').height;
  const platform = jest.replaceProperty(Platform, 'OS', 'ios');
  afterEach(() => platform.replaceValue('ios'));
  afterAll(() => platform.restore());

  const renderIn = (mode: SheetMode) => {
    const { result } = renderHook(() => useBottomSheetInternal(), {
      wrapper: fieldIn(mode),
    });
    return () => result.current.animatedKeyboardState.get();
  };

  describe.each<SheetMode>(['view', 'form', 'list'])('of mode %s', mode => {
    it('lifts the sheet over the keyboard while it has the focus', async () => {
      const user = userEvent.setup();
      const keyboard = renderIn(mode);

      // Another field's keyboard, which is none of the sheet's.
      openKeyboard({ screenY: windowHeight - 200, height: 200 });
      expect(keyboard().status).not.toBe(KEYBOARD_STATUS.SHOWN);

      await user.type(screen.getByTestId('input'), 'milk', { skipBlur: true });
      expect(keyboard()).toMatchObject({
        status: KEYBOARD_STATUS.SHOWN,
        height: 200,
      });

      // The keyboard grows by its row of suggestions.
      openKeyboard({ screenY: windowHeight - 250, height: 250 });
      expect(keyboard().height).toBe(250);

      // Clearing it ends in a blur, which takes the focus back.
      await user.clear(screen.getByTestId('input'));
      openKeyboard({ screenY: windowHeight - 300, height: 300 });
      expect(keyboard().height).toBe(250);
    });

    it('hands gorhom its focus on Android', async () => {
      platform.replaceValue('android');
      const user = userEvent.setup();
      const keyboard = renderIn(mode);
      expect(keyboard().target).toBeUndefined();

      await user.type(screen.getByTestId('input'), 'milk', { skipBlur: true });
      expect(keyboard().target).toBeDefined();

      await user.clear(screen.getByTestId('input'));
      expect(keyboard().target).toBeUndefined();
    });
  });

  // An iPad's window can be smaller than the screen the keyboard spans.
  it.each([
    ['reaches past its bottom', windowHeight - 120, 400, 120],
    ['lies below it', windowHeight + 30, 400, 0],
    ['floats over it', windowHeight - 500, 260, 0],
  ])(
    'counts only what the keyboard covers of a window when it %s',
    async (_, screenY, height, covered) => {
      const user = userEvent.setup();
      const keyboard = renderIn('form');

      await user.type(screen.getByTestId('input'), 'milk', { skipBlur: true });
      openKeyboard({ screenY, height });

      expect(keyboard()).toMatchObject({
        status: KEYBOARD_STATUS.SHOWN,
        height: covered,
      });
    },
  );

  // A sheet's input reads the sheet it sits in, and throws outside one.
  it("is React Native's input outside one", () => {
    render(<ThemedTextInput testID="input" />);

    expect(screen.getByTestId('input')).toBeOnTheScreen();
  });
});

// A field focused while its sheet slides in is measured below the keyboard and
// scrolled out of view, so `autoFocus` waits for the sheet to stop.
describe('an autofocused field in a sheet', () => {
  type Reaction = [() => boolean, (arrived: boolean) => void];
  const reactionMock = useAnimatedReaction as unknown as jest.Mock<
    void,
    Reaction
  >;

  const renderField = (autoFocus: boolean) => {
    const sheet: { internal?: ReturnType<typeof useBottomSheetInternal> } = {};
    const Probe = () => {
      sheet.internal = useBottomSheetInternal();
      return null;
    };
    const field = React.createRef<ThemedTextInputRef>();
    reactionMock.mockClear();
    renderOnDevice(
      <Sheet mode="form" visible onDismiss={jest.fn()}>
        <Probe />
        <ThemedTextInput ref={field} autoFocus={autoFocus} />
      </Sheet>,
    );
    const [prepare, react] = reactionMock.mock.lastCall ?? [];
    const { internal } = sheet;
    if (!prepare || !react || !internal || !field.current) {
      throw new Error('the field did not mount in a sheet');
    }
    const focus = jest.spyOn(field.current, 'focus');
    return { internal, prepare, react, focus };
  };

  it('does not take focus while the sheet is still moving', () => {
    const { internal, prepare } = renderField(true);
    internal.animatedAnimationState.set({
      ...internal.animatedAnimationState.get(),
      status: ANIMATION_STATUS.RUNNING,
    });

    expect(prepare()).toBe(false);
  });

  it('takes focus once the sheet has stopped, and only once', () => {
    const { prepare, react, focus } = renderField(true);

    expect(prepare()).toBe(true);
    react(true);
    // The keyboard moves the sheet again; a field the person left stays left.
    react(false);
    react(true);

    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('never takes focus unasked', () => {
    const { prepare } = renderField(false);

    expect(prepare()).toBe(false);
  });
});

// RN's TextInput defaults to dark text, so an input whose style omits `color`
// renders what the user typed nearly invisible on the dark theme. The atom
// supplies it so no call site has to remember.
// Last wins, as RN resolves a style array.
const colorOf = (testID: string) =>
  [screen.getByTestId(testID).props.style]
    .flat(Infinity)
    .filter(Boolean)
    .map(style => (style as { color?: string }).color)
    .filter(Boolean)
    .at(-1);

describe('ThemedTextInput', () => {
  const Input = ThemedTextInput;

  it('carries a text color when the caller passes no style', () => {
    render(<Input testID="input" />);

    expect(colorOf('input')).toBeTruthy();
  });

  it('carries a text color when the caller style omits one', () => {
    render(<Input testID="input" style={{ padding: 12 }} />);

    expect(colorOf('input')).toBeTruthy();
  });

  it('lets a call site override the color', () => {
    // CodeInput hides its capture field behind decorative cells this way.
    render(<Input testID="input" style={{ color: 'transparent' }} />);

    expect(colorOf('input')).toBe('transparent');
  });
});

/**
 * `withUnistyles` flattens the style prop ONCE. A wrapper that nests a caller's
 * array inside its own leaves `[base, [a, b]]`, and the styles inside that
 * second level never resolve — the field renders without them, silently.
 */
describe('ThemedTextInput style composition', () => {
  const Input = ThemedTextInput;

  const depth = (style: unknown): number =>
    Array.isArray(style) ? 1 + Math.max(0, ...style.map(depth)) : 0;

  it('stays within one flatten when the caller passes an array', () => {
    render(<Input testID="input" style={[{ margin: 1 }, { padding: 2 }]} />);

    expect(depth(screen.getByTestId('input').props.style)).toBeLessThanOrEqual(
      1,
    );
  });

  it('keeps every caller style reachable after that flatten', () => {
    render(<Input testID="input" style={[{ margin: 1 }, { padding: 2 }]} />);

    const onePass = [screen.getByTestId('input').props.style].flat();

    expect(onePass).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ margin: 1 }),
        expect.objectContaining({ padding: 2 }),
      ]),
    );
  });
});
