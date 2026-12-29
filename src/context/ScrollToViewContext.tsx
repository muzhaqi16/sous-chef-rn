import type { ViewInstance } from 'react-native';
import { createValueContext } from '#hooks/utils/createValueContext';

/** Brings a view the page or sheet holds into sight. */
export type ScrollToView = (view: ViewInstance) => void;

const ScrollToViewContext = createValueContext<ScrollToView>('ScrollToView');

/**
 * Set by `Screen` around a page that scrolls, which starts at the view, and by
 * `Sheet` around content it scrolls, which moves no further than it takes.
 */
export const ScrollToViewProvider = ScrollToViewContext.Provider;

/** Null outside content that scrolls. */
export const useScrollToView = (): ScrollToView | null =>
  ScrollToViewContext.useOptionalValue();
