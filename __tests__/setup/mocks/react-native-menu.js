'use no memo';
/**
 * @react-native-menu/menu draws its menu natively. Here a tap on the trigger
 * opens it in place: each action is a `menuitem` named by its title (its `id`
 * is its testID, as the library's own mock has it), and choosing one closes
 * the menu and answers `onPressAction` as the native menu does.
 */
jest.mock('@react-native-menu/menu', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');

  function MenuView({ actions, onPressAction, children, style, testID }) {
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
                  onPressAction?.({ nativeEvent: { event: action.id } });
                },
              },
              React.createElement(Text, null, action.title),
            ),
          )
      : null;
    return React.createElement(
      View,
      { style, testID },
      React.createElement(
        Pressable,
        { onPress: () => setOpen(true) },
        children,
      ),
      choices,
    );
  }

  return { MenuView };
});
