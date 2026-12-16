/**
 * Where the device lays out a view. Jest lays nothing out, and React Native's
 * preset reports no layout and answers no `measure`. On a device a host view
 * (a `View`, a `TextInput`) answers `getBoundingClientRect`, `measure`,
 * `measureInWindow` and `measureLayout` with the rect `measuresAt` states;
 * after `laysOut`, each `View` also reports it as it mounts (`onLayout`). Both
 * end with the test. Tested by: the harness's layout cases (`renderOnDevice.test.tsx`).
 */
import type { ViewInstance } from 'react-native';

/** A view's rect on the screen, in points. */
export interface LaidOut {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A row's rect on a phone's screen, for a test that states none. */
const DEFAULT_LAYOUT: LaidOut = {
  x: 16,
  y: 120,
  width: 343,
  height: 44,
};

type Measures = 'measure' | 'measureInWindow' | 'measureLayout';

const MEASURES: readonly Measures[] = [
  'measure',
  'measureInWindow',
  'measureLayout',
];

/** What a host view's `getBoundingClientRect` answers for `rect`. */
export function domRect({
  x,
  y,
  width,
  height,
}: LaidOut): ReturnType<ViewInstance['getBoundingClientRect']> {
  const edges = { top: y, right: x + width, bottom: y + height, left: x };
  return {
    x,
    y,
    width,
    height,
    ...edges,
    toJSON: () => ({ x, y, width, height, ...edges }),
  };
}

type RectRead = ViewInstance['getBoundingClientRect'];

// The View and TextInput the preset mocks, whose `getBoundingClientRect` the
// setup gives (`__tests__/setup/mocks/react-native-host-views.js`).
const hostPrototypes = () =>
  (['View', 'TextInput'] as const).map(
    host =>
      jest.requireActual<{
        default: { prototype: { getBoundingClientRect: RectRead } };
      }>(`@react-native/jest-preset/jest/mocks/${host}`).default.prototype,
  );

// Mock functions on the prototype of every View and TextInput the preset mocks.
const hostMethods = () =>
  jest.requireActual<{ default: Record<Measures, jest.Mock> }>(
    '@react-native/jest-preset/jest/MockNativeMethods',
  ).default;

/** What a layout pass tells a view's `onLayout`. */
interface LayoutEvent {
  nativeEvent: { layout: LaidOut };
}

/** The preset's `View`: a class, so a layout pass can run as one mounts. */
interface HostView {
  prototype: {
    componentDidMount?: (this: {
      props: { onLayout?: (event: LayoutEvent) => void };
    }) => void;
  };
}

const hostView = () =>
  jest.requireActual<{ default: HostView }>(
    '@react-native/jest-preset/jest/mocks/View',
  ).default;

/** What each method did before this test laid views out, put back after it. */
let before: Map<
  Measures,
  ReturnType<jest.Mock['getMockImplementation']>
> | null = null;
let rectsBefore: RectRead[] | null = null;
let mountedBefore: {
  had: boolean;
  was: HostView['prototype']['componentDidMount'];
} | null = null;

/** Each host view answers `rect` when measured. */
export function measuresAt(rect: LaidOut = DEFAULT_LAYOUT): void {
  const methods = hostMethods();
  before ??= new Map(
    MEASURES.map(name => [name, methods[name].getMockImplementation()]),
  );
  const prototypes = hostPrototypes();
  rectsBefore ??= prototypes.map(host => host.getBoundingClientRect);
  for (const host of prototypes)
    host.getBoundingClientRect = () => domRect(rect);
  const { x, y, width, height } = rect;
  methods.measure.mockImplementation(
    (
      done: (
        left: number,
        top: number,
        w: number,
        h: number,
        pageX: number,
        pageY: number,
      ) => void,
    ) => {
      done(x, y, width, height, x, y);
    },
  );
  methods.measureInWindow.mockImplementation(
    (done: (left: number, top: number, w: number, h: number) => void) => {
      done(x, y, width, height);
    },
  );
  methods.measureLayout.mockImplementation(
    (
      _relativeTo: unknown,
      done: (left: number, top: number, w: number, h: number) => void,
    ) => {
      done(x, y, width, height);
    },
  );
}

/** Each `View` that mounts reports `rect` as its layout, and measures at it. */
export function laysOut(rect: LaidOut = DEFAULT_LAYOUT): void {
  measuresAt(rect);
  const { x, y, width, height } = rect;
  const view = hostView().prototype;
  mountedBefore ??= {
    had: Object.hasOwn(view, 'componentDidMount'),
    was: view.componentDidMount,
  };
  view.componentDidMount = function reportLayout() {
    this.props.onLayout?.({ nativeEvent: { layout: { x, y, width, height } } });
  };
}

afterEach(() => {
  if (mountedBefore) {
    const view = hostView().prototype;
    if (mountedBefore.had) view.componentDidMount = mountedBefore.was;
    else delete view.componentDidMount;
    mountedBefore = null;
  }
  if (rectsBefore) {
    const reads = rectsBefore;
    hostPrototypes().forEach((host, index) => {
      const read = reads[index];
      if (read) host.getBoundingClientRect = read;
    });
    rectsBefore = null;
  }
  if (!before) return;
  const methods = hostMethods();
  for (const [name, implementation] of before) {
    if (implementation) methods[name].mockImplementation(implementation);
    else methods[name].mockReset();
  }
  before = null;
});
