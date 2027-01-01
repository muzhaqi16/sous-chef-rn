'use no memo';
jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  const noOp = jest.fn();
  const returnSelf = jest.fn(function () {
    return this;
  });
  // Real `Easing.bezier` returns a factory, and a layout builder's `.easing()`
  // takes its `factory()`.
  const bezierEasing = Object.assign(jest.fn(), { factory: () => noOp });
  const mockSharedValue = initialValue => {
    const sv = {
      value: initialValue,
      addListener: noOp,
      removeListener: noOp,
      modify: noOp,
      get: jest.fn(() => sv.value),
      set: jest.fn(v => {
        Object.assign(sv, { value: v });
      }),
    };
    return sv;
  };

  return {
    __esModule: true,
    // Dev-only helper the Worklets Babel plugin invokes when processing a
    // dynamic `style` prop on a non-core component (e.g. a Pressable wrapper
    // like AppPressable). Real Reanimated exports it; the mock must too or any
    // component with a dynamic inline style throws "not a function" at render.
    getUseOfValueInStyleWarning: jest.fn(() => ''),
    default: {
      createAnimatedComponent: component => component,
      addWhitelistedNativeProps: noOp,
      addWhitelistedUIProps: noOp,
      call: noOp,
      event: noOp,
      Value: jest.fn(() => ({ setValue: noOp })),
      Node: jest.fn(),
      View: View,
      Text: require('react-native').Text,
      Image: require('react-native').Image,
      ScrollView: require('react-native').ScrollView,
      FlatList: require('react-native').FlatList,
    },
    useSharedValue: jest.fn(mockSharedValue),
    makeMutable: jest.fn(mockSharedValue),
    useAnimatedStyle: jest.fn(() => ({})),
    useAnimatedProps: jest.fn(() => ({})),
    useDerivedValue: jest.fn(fn => mockSharedValue(fn())),
    useAnimatedGestureHandler: jest.fn(() => ({})),
    useAnimatedScrollHandler: jest.fn(() => ({})),
    useScrollOffset: jest.fn(() => mockSharedValue(0)),
    useAnimatedRef: jest.fn(() => ({ current: null })),
    useAnimatedReaction: jest.fn(),
    useReducedMotion: jest.fn(() => false),
    withTiming: jest.fn((toValue, _config, callback) => {
      // Mirror real Reanimated semantics enough for tests: when a completion
      // callback is provided, invoke it synchronously as if the animation had
      // finished. Without this, code that waits for the callback (e.g.
      // backdrop slot cleanup) would never advance.
      if (typeof callback === 'function') callback(true);
      return toValue;
    }),
    withSpring: jest.fn(toValue => toValue),
    withDecay: jest.fn(config => config),
    withDelay: jest.fn((_, animation) => animation),
    withSequence: jest.fn((...animations) => animations[animations.length - 1]),
    withRepeat: jest.fn(animation => animation),
    cancelAnimation: noOp,
    Easing: {
      linear: noOp,
      ease: noOp,
      quad: noOp,
      cubic: noOp,
      poly: noOp,
      sin: noOp,
      circle: noOp,
      exp: noOp,
      elastic: noOp,
      back: noOp,
      bounce: noOp,
      bezier: jest.fn(() => bezierEasing),
      bezierFn: jest.fn(() => noOp),
      steps: jest.fn(() => noOp),
      in: noOp,
      out: noOp,
      inOut: noOp,
    },
    Extrapolation: { EXTEND: 'extend', CLAMP: 'clamp', IDENTITY: 'identity' },
    interpolate: jest.fn(value => value),
    interpolateColor: jest.fn(() => 'rgba(0,0,0,0)'),
    runOnUI: jest.fn(fn => fn),
    createAnimatedComponent: component => component,
    FadeIn: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    FadeOut: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    FadeInDown: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    FadeInUp: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    FadeInRight: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    FadeOutDown: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    FadeOutUp: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    SlideInDown: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    SlideOutUp: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    SlideInRight: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    SlideOutRight: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    SlideInLeft: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    SlideOutLeft: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    ZoomIn: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    ZoomOut: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    Layout: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    LinearTransition: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    // Only gates its children's layout animations; it renders them as they are.
    LayoutAnimationConfig: ({ children }) => children,
    // CSS animations and transitions are style props, so their rules pass through.
    css: { create: styles => styles, keyframes: keyframes => keyframes },
    // `display: contents` natively: it adds no box around its children.
    SharedTransitionBoundary: ({ children }) => children,
    SharedTransition: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      easing: returnSelf,
      reduceMotion: returnSelf,
      fadeContent: returnSelf,
    },
    SequencedTransition: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    EntryExitTransition: {
      duration: returnSelf,
      delay: returnSelf,
      springify: returnSelf,
      damping: returnSelf,
      stiffness: returnSelf,
      mass: returnSelf,
      easing: returnSelf,
    },
    measure: jest.fn(() => ({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      pageX: 0,
      pageY: 0,
    })),
    scrollTo: noOp,
    setGestureState: noOp,
  };
});
