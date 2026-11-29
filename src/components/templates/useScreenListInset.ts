import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native-unistyles';

/**
 * The leading and trailing space a `Screen scroll="list"` child's content
 * container takes: the scaffold cannot pad a list it does not own, so the list
 * reads the same values the other scroll modes get. The lead-in sits in the
 * content, so the rows scroll up to the header. `belowControls`: the list sits
 * in a `ListWithControls`, whose controls hold that gap so the rows stop short
 * of them.
 */
export const useScreenListInset = ({
  belowControls = false,
}: { belowControls?: boolean } = {}) => {
  const { bottom } = useSafeAreaInsets();
  return styles.listContent(bottom, belowControls);
};

const styles = StyleSheet.create(theme => ({
  listContent: (bottomInset: number, belowControls: boolean) => ({
    paddingTop: belowControls ? 0 : theme.layout.pageTop,
    paddingBottom: bottomInset + theme.layout.pageBottom,
  }),
}));
