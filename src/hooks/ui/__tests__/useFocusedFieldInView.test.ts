import {
  Keyboard,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { domRect } from '#/test-utils/builders/layout';
import { bringIntoView } from '../useFocusedFieldInView';

const GAP = 10;

const at = (top: number, bottom: number) =>
  ({
    getBoundingClientRect: () =>
      domRect({ x: 0, y: top, width: 390, height: bottom - top }),
  } as unknown as ViewInstance);

/** A scroll view from 100 to 800 down the window, scrolled by 50. */
const scrolled = () => {
  const scrollTo = jest.fn();
  const scroller = {
    ...at(100, 800),
    scrollTop: 50,
    scrollTo,
  } as unknown as ScrollViewInstance;
  return { scroller, scrollTo };
};

const keyboardAt = (screenY: number) =>
  jest
    .spyOn(Keyboard, 'metrics')
    .mockReturnValue({ screenX: 0, screenY, width: 390, height: 300 });

describe('bringIntoView', () => {
  afterEach(() => jest.restoreAllMocks());

  it('leaves a view that shows where it is', () => {
    const { scroller, scrollTo } = scrolled();

    expect(bringIntoView(scroller, { from: at(200, 790), gap: GAP })).toBe(0);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('scrolls no further than shows the end of a view below', () => {
    const { scroller, scrollTo } = scrolled();

    expect(bringIntoView(scroller, { from: at(700, 830), gap: GAP })).toBe(0);
    expect(scrollTo).toHaveBeenCalledWith({
      y: 50 + (830 + GAP - 800),
      animated: false,
    });
  });

  it('shows a field and the list below it above the keyboard', () => {
    keyboardAt(500);
    const { scroller, scrollTo } = scrolled();

    expect(
      bringIntoView(scroller, {
        from: at(400, 450),
        through: at(454, 654),
        gap: GAP,
        animated: true,
      }),
    ).toBe(0);
    expect(scrollTo).toHaveBeenCalledWith({
      y: 50 + (654 + GAP - 500),
      animated: true,
    });
  });

  it('shows the start of what is too tall, and says by how much it is', () => {
    keyboardAt(300);
    const { scroller, scrollTo } = scrolled();

    expect(
      bringIntoView(scroller, {
        from: at(250, 300),
        through: at(304, 504),
        gap: GAP,
      }),
    ).toBe(504 + GAP - 250 - (300 - 100));
    expect(scrollTo).toHaveBeenCalledWith({
      y: 50 + (250 - 100),
      animated: false,
    });
  });
});
