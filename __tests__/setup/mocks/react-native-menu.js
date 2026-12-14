'use no memo';
/**
 * @react-native-menu/menu draws its menu natively. Here a tap on the trigger
 * opens it in place: each action is a `menuitem` named by its title (its `id`
 * is its testID, as the library's own mock has it), and choosing one closes
 * the menu and answers `onPressAction` as the native menu does, with
 * `onOpenMenu` and `onCloseMenu` around it.
 */
jest.mock('@react-native-menu/menu', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');

  function MenuView({
    actions,
    onPressAction,
    onOpenMenu,
    onCloseMenu,
    children,
    style,
    testID,
    accessibilityLabel,
  }) {
    const [open, setOpen] = React.useState(false);
    const choices = open
      ? actions
          .filter(action => !action.attributes?.hidden)
          .map(action =>
            React.createElement(
              Pressable,
              {
                key: action.id ?? action.title,
                testID: action.id,
                accessibilityRole: 'menuitem',
                disabled: !!action.attributes?.disabled,
                onPress: () => {
                  setOpen(false);
                  onCloseMenu?.();
                  onPressAction?.({ nativeEvent: { event: action.id } });
                },
              },
              React.createElement(Text, null, action.title),
            ),
          )
      : null;
    // The native view is the trigger: it takes the style, the name and the tap.
    return React.createElement(
      View,
      null,
      React.createElement(
        Pressable,
        {
          style,
          testID,
          accessibilityRole: 'button',
          accessibilityLabel,
          onPress: () => {
            setOpen(true);
            onOpenMenu?.();
          },
        },
        children,
      ),
      choices,
    );
  }

  return { MenuView };
});
