'use no memo';
/**
 * gorhom's edge, as `EdgeServer` is the network's: what each `BottomSheetModal`
 * was handed as it presented, oldest first, this test's only. Read it through
 * `#/test-utils/gorhomEdge`.
 */
const mockModalsPresented = [];
beforeEach(() => {
  mockModalsPresented.length = 0;
});

jest.mock('@gorhom/bottom-sheet', () => {
  const React = require('react');
  const { StyleSheet, View, TextInput } = require('react-native');
  // The installed portal, whose content sees only the providers above its host.
  const { Portal, PortalProvider } = jest.requireActual(
    '@gorhom/portal/lib/commonjs',
  );
  const HostContext = React.createContext(false);
  const ANIMATION_STATUS = {
    UNDETERMINED: 0,
    RUNNING: 1,
    STOPPED: 2,
    INTERRUPTED: 3,
  };
  const sharedValue = initial => {
    const sv = {
      value: initial,
      get: () => sv.value,
      // Reanimated's `set` takes a value or an updater of the current one.
      set: next =>
        Object.assign(sv, {
          value: typeof next === 'function' ? next(sv.value) : next,
        }),
    };
    return sv;
  };
  // What `useBottomSheetInternal` reads: set inside a sheet, null outside. A
  // sheet here has arrived: its opening animation stopped at its first detent.
  const InternalContext = React.createContext(null);
  function InSheet({ backdrop: Backdrop, children }) {
    const [internal] = React.useState(() => ({
      animatedAnimationState: sharedValue({ status: ANIMATION_STATUS.STOPPED }),
      animatedIndex: sharedValue(0),
      animatedPosition: sharedValue(0),
      animatedKeyboardState: sharedValue({
        status: 0,
        height: 0,
        heightWithinContainer: 0,
        easing: 'keyboard',
        duration: 500,
      }),
    }));
    return React.createElement(
      InternalContext.Provider,
      { value: internal },
      // gorhom draws the backdrop first, under the sheet, filling its host.
      Backdrop
        ? React.createElement(Backdrop, {
            animatedIndex: internal.animatedIndex,
            animatedPosition: internal.animatedPosition,
            style: StyleSheet.absoluteFill,
          })
        : null,
      children,
    );
  }
  const useBottomSheetInternal = unsafe => {
    const internal = React.useContext(InternalContext);
    if (!unsafe && internal === null) {
      throw "'useBottomSheetInternal' cannot be used out of the BottomSheet!";
    }
    return internal;
  };
  /** Clears the keyboard's target if `target` still holds it. */
  const releaseFocus = (keyboardState, target) => {
    if (target !== undefined && keyboardState.get().target === target) {
      keyboardState.set(state => ({ ...state, target: undefined }));
    }
  };
  // As gorhom's: it reads its sheet, so it throws outside one, and it hands the
  // sheet's keyboard handling its focus, taken back on blur or unmount.
  function BottomSheetTextInput({ onFocus, onBlur, ...rest }) {
    const { animatedKeyboardState } = useBottomSheetInternal();
    const focusedAs = React.useRef(undefined);
    React.useEffect(
      () => () => releaseFocus(animatedKeyboardState, focusedAs.current),
      [animatedKeyboardState],
    );
    return React.createElement(TextInput, {
      ...rest,
      onFocus: event => {
        focusedAs.current = event.nativeEvent.target;
        animatedKeyboardState.set(state => ({
          ...state,
          target: event.nativeEvent.target,
        }));
        onFocus?.(event);
      },
      onBlur: event => {
        releaseFocus(animatedKeyboardState, event.nativeEvent.target);
        onBlur?.(event);
      },
    });
  }

  return {
    __esModule: true,
    default: function BottomSheet({ ref, ...props }) {
      React.useImperativeHandle(ref, () => ({
        snapToIndex: jest.fn(),
        snapToPosition: jest.fn(),
        expand: jest.fn(),
        collapse: jest.fn(),
        close: jest.fn(),
        forceClose: jest.fn(),
      }));
      return React.createElement(
        InSheet,
        null,
        React.createElement(View, props),
      );
    },
    BottomSheetModal: function BottomSheetModal({ ref, ...props }) {
      const [presented, setPresented] = React.useState(false);
      const dismissalVersion = React.useRef(0);
      const dismiss = () => {
        if (!presented) return;
        // gorhom animates the sheet closed from the stop it rests on, reporting
        // the close as it starts, then unmounts it.
        props.onAnimate?.(props.index ?? 0, -1, 0, 0);
        setPresented(false);
        const version = ++dismissalVersion.current;
        Promise.resolve().then(() => {
          if (version === dismissalVersion.current) props.onDismiss?.();
        });
      };
      React.useImperativeHandle(ref, () => ({
        present: () => {
          dismissalVersion.current += 1;
          mockModalsPresented.push(props);
          setPresented(true);
        },
        dismiss,
        snapToIndex: jest.fn(),
        expand: jest.fn(),
        collapse: jest.fn(),
        close: dismiss,
        forceClose: dismiss,
      }));
      const {
        handleComponent: Handle,
        footerComponent: Footer,
        backdropComponent,
        children,
        ...rest
      } = props;
      const hosted = React.useContext(HostContext);
      if (!presented) return null;
      const sheet = React.createElement(
        InSheet,
        { backdrop: backdropComponent },
        React.createElement(
          View,
          rest,
          Handle ? React.createElement(Handle) : null,
          children,
          Footer
            ? React.createElement(Footer, {
                animatedFooterPosition: { value: 0 },
              })
            : null,
        ),
      );
      // With no host mounted, as in a bare render, it is drawn in place.
      return hosted ? React.createElement(Portal, null, sheet) : sheet;
    },
    BottomSheetModalProvider: ({ children }) =>
      React.createElement(
        HostContext.Provider,
        { value: true },
        React.createElement(PortalProvider, null, children),
      ),
    BottomSheetBackdrop: props => React.createElement(View, props),
    BottomSheetView: props => React.createElement(View, props),
    BottomSheetScrollView: props => React.createElement(View, props),
    BottomSheetFlatList: props => React.createElement(View, props),
    BottomSheetTextInput,
    ANIMATION_STATUS,
    useBottomSheetInternal,
    modalsPresented: mockModalsPresented,
    BottomSheetFooter: props => React.createElement(View, props),
    BottomSheetHandle: props => React.createElement(View, props),
    useBottomSheet: jest.fn(() => ({
      snapToIndex: jest.fn(),
      expand: jest.fn(),
      collapse: jest.fn(),
      close: jest.fn(),
    })),
    useBottomSheetModal: jest.fn(() => ({
      dismiss: jest.fn(),
      dismissAll: jest.fn(),
    })),
    useBottomSheetDynamicSnapPoints: jest.fn(() => ({
      animatedHandleHeight: { value: 0 },
      animatedSnapPoints: { value: [0] },
      animatedContentHeight: { value: 0 },
      handleContentLayout: jest.fn(),
    })),
    useBottomSheetSpringConfigs: jest.fn(config => config),
    // `BottomSheetKeyboardAwareScrollView` builds its base component at module
    // scope from these two, so a suite that merely imports something rendering
    // `BottomSheetFormScrollView` fails to load without them.
    SCROLLABLE_TYPE: {
      UNDETERMINED: 0,
      VIEW: 1,
      FLATLIST: 2,
      SCROLLVIEW: 3,
      SECTIONLIST: 4,
      VIRTUALIZEDLIST: 5,
    },
    createBottomSheetScrollableComponent: (_type, Scrollable) =>
      function BottomSheetScrollable(props) {
        return React.createElement(Scrollable, props);
      },
    useBottomSheetScrollableCreator: jest.fn(() => {
      const ScrollableMock = props => React.createElement(View, props);
      return ScrollableMock;
    }),
  };
});
