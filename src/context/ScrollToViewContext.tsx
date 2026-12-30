import type { ViewInstance } from 'react-native';
import { createValueContext } from '#hooks/utils/createValueContext';

/**
 * Brings a view the page or sheet holds into sight. With the `list` a field
 * opens below itself, it shows both, moving no further than that takes, and
 * answers how much too tall the two are for the room.
 */
export type ScrollToView = (view: ViewInstance, list?: ViewInstance) => number;

const ScrollToViewContext = createValueContext<ScrollToView>('ScrollToView');

/**
 * Set by `Screen` around a page that scrolls, which starts at the view, and by
 * `Sheet` and `BottomSheetFormScrollView` around content they scroll, which
 * moves no further than it takes.
 */
export const ScrollToViewProvider = ScrollToViewContext.Provider;

/** Null outside content that scrolls. */
export const useScrollToView = (): ScrollToView | null =>
  ScrollToViewContext.useOptionalValue();
