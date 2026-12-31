import { fireEvent, screen } from '@testing-library/react-native';

/** The row that says `text`, which holds its actions; null where it offers none. */
const rowSaying = (text: string) => {
  let node = screen.getByText(text).parent;
  while (node && !node.props.accessibilityActions) node = node.parent;
  return node;
};

/** The swipe actions a row offers, by the name assistive tech reads them by. */
export const rowActions = (text: string): string[] =>
  (rowSaying(text)?.props.accessibilityActions ?? []).map(
    (action: { name: string }) => action.name,
  );

/** Takes a swipe action of a row, as assistive tech does. */
export function takeRowAction(text: string, actionName: string) {
  const row = rowSaying(text);
  if (!row) throw new Error(`the row that says ${text} offers no actions`);
  fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName } });
}
